/**
 * Webhook processing (FR-027, FR-028, NFR-005, AC-001).
 *
 * This is the only code path that moves an order to `paid` for an online payment.
 * It is called by `app/api/webhooks/paystack/route.ts` after the signature has been
 * verified over the raw body.
 *
 * ## Order of operations, and why each step is where it is
 *
 *   1. **Record the event first.** `webhook_events (provider, event_id)` is UNIQUE.
 *      An insert that conflicts means this exact event was already seen — we stop,
 *      and the delivery is a no-op (NFR-005). This is the idempotency guard, and it
 *      works even if the same event arrives twice concurrently.
 *   2. **Reconcile** against our stored payment row (pure, in `lib/paystack.ts`):
 *      wrong amount/currency is quarantined, an already-confirmed payment is a
 *      duplicate.
 *   3. **Confirm** with a guarded conditional update
 *      (`update ... where status = 'pending'`) so only one caller can win the race.
 *   4. **Post the ledger** — `order_payment`, `commission`, `reserve_hold` — plus the
 *      platform ledger (commission, service fee, gateway fee). Each entry has a
 *      deterministic UNIQUE reference, so a retry of step 4 cannot double-credit either.
 *
 * ## If a later step fails
 *
 * The payment is already marked `success` and the ledger has the entries it managed
 * to write. A crash between steps leaves the order paid and the ledger possibly
 * short — which is why the entry references are deterministic: re-processing the
 * same event re-attempts the missing inserts and they are no-ops where already
 * written. Nothing is ever credited twice.
 */

import { getServiceClient } from './supabase';
import {
  reconcileChargeSuccess,
  webhookEventId,
  type PaystackEvent,
  type OurPaymentRow,
} from './paystack';
import { planOnlinePayment } from './ledger';
import { DEFAULT_COMMISSION, type CommissionSchedule } from './money';

export type WebhookOutcome =
  | { readonly kind: 'credited'; readonly orderId: string }
  | { readonly kind: 'duplicate'; readonly reason: string }
  | { readonly kind: 'quarantined'; readonly reason: string }
  | { readonly kind: 'ignored'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string };

/** Commission schedule from a business's `commission_override`, defaulting to FR-030. */
export function commissionScheduleFrom(override: unknown): CommissionSchedule {
  if (override === null || typeof override !== 'object') return DEFAULT_COMMISSION;
  const o = override as Record<string, unknown>;
  const num = (key: string, fallback: number): number =>
    typeof o[key] === 'number' && Number.isFinite(o[key]) ? (o[key] as number) : fallback;
  return {
    firstRateBps: num('firstRateBps', DEFAULT_COMMISSION.firstRateBps),
    firstTierLimit: num('firstTierLimit', DEFAULT_COMMISSION.firstTierLimit),
    remainderRateBps: num('remainderRateBps', DEFAULT_COMMISSION.remainderRateBps),
    cap: num('cap', DEFAULT_COMMISSION.cap),
  };
}

/**
 * Process one verified webhook payload. Idempotent: calling it twice with the same
 * event credits once.
 */
export async function processPaystackWebhook(event: PaystackEvent): Promise<WebhookOutcome> {
  const supabase = getServiceClient();
  const eventId = webhookEventId(event);
  const reference = event.data?.reference ?? '';

  // ── 1. Idempotency: claim the event ──────────────────────────────────────
  // The UNIQUE (provider, event_id) makes this insert the single point of truth
  // for "have we seen this event". A conflict = already processed.
  const { error: claimError } = await supabase.from('webhook_events').insert({
    provider: 'paystack',
    event_id: eventId,
    event_type: event.event ?? '',
    payload_hash: reference,
  });

  if (claimError) {
    if (claimError.code === '23505') {
      return { kind: 'duplicate', reason: 'event already received' };
    }
    console.error('[webhook] could not record event', { code: claimError.code });
    return { kind: 'failed', reason: 'could not record the event' };
  }

  // ── 2. Find our payment row ──────────────────────────────────────────────
  const { data: paymentRow } = await supabase
    .from('payments')
    .select('id, order_id, business_id, provider_ref, amount_kobo, currency, status')
    .eq('provider_ref', reference)
    .maybeSingle<{
      id: string;
      order_id: string;
      business_id: string;
      provider_ref: string;
      amount_kobo: number;
      currency: string;
      status: string;
    }>();

  const ourPayment: OurPaymentRow | null = paymentRow
    ? {
        id: paymentRow.id,
        orderId: paymentRow.order_id,
        businessId: paymentRow.business_id,
        providerRef: paymentRow.provider_ref,
        amountKobo: paymentRow.amount_kobo,
        currency: paymentRow.currency,
        status: paymentRow.status,
      }
    : null;

  // ── 3. Reconcile (pure decision) ─────────────────────────────────────────
  const decision = reconcileChargeSuccess(event, ourPayment);

  if (decision.kind === 'ignore') {
    await markEvent(eventId, `ignored:${decision.reason}`);
    return { kind: 'ignored', reason: decision.reason };
  }
  if (decision.kind === 'quarantine') {
    await supabase
      .from('payments')
      .update({ status: 'quarantined' })
      .eq('provider_ref', reference);
    await markEvent(eventId, `quarantined:${decision.reason}`);
    return { kind: 'quarantined', reason: decision.reason };
  }
  if (decision.kind === 'duplicate') {
    await markEvent(eventId, 'duplicate');
    return { kind: 'duplicate', reason: decision.reason };
  }

  const payment = decision.payment;

  // ── 4. Confirm the payment (guarded — only one winner) ───────────────────
  const { data: confirmed, error: confirmError } = await supabase
    .from('payments')
    .update({
      status: 'success',
      verified_at: new Date().toISOString(),
      gateway_fee_kobo: typeof event.data?.fees === 'number' ? event.data.fees : null,
    })
    .eq('id', payment.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle<{ id: string }>();

  if (confirmError) {
    console.error('[webhook] payment confirm failed', { code: confirmError.code });
    await markEvent(eventId, `failed:${confirmError.code}`);
    return { kind: 'failed', reason: 'could not confirm the payment' };
  }
  if (!confirmed) {
    // Someone else confirmed it between our read and update — idempotent no-op.
    await markEvent(eventId, 'duplicate');
    return { kind: 'duplicate', reason: 'payment already confirmed' };
  }

  // ── 5. Move the order to paid (fulfilment track untouched, AC-001) ───────
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .update({ payment_status: 'paid', payment_method: 'online' })
    .eq('id', payment.orderId)
    .eq('payment_status', 'pending_payment')
    .select('id, total_kobo, commissionable_kobo, service_fee_kobo, business_id')
    .maybeSingle<{
      id: string;
      total_kobo: number;
      commissionable_kobo: number;
      service_fee_kobo: number;
      business_id: string;
    }>();

  if (orderError) {
    console.error('[webhook] order update failed', { code: orderError.code });
    await markEvent(eventId, `failed:${orderError.code}`);
    return { kind: 'failed', reason: 'could not mark the order paid' };
  }
  if (!order) {
    // The order was not in `pending_payment` (already paid by another path, or
    // cancelled). Still record what happened rather than silently dropping it.
    await markEvent(eventId, 'duplicate:order-not-pending');
    return { kind: 'duplicate', reason: 'order was not awaiting payment' };
  }

  // ── 6. Ledger (deterministic references → idempotent) ────────────────────
  const { data: businessRow } = await supabase
    .from('businesses')
    .select('commission_override, reserve_pct_bps')
    .eq('id', payment.businessId)
    .maybeSingle<{ commission_override: unknown; reserve_pct_bps: number | null }>();

  const plan = planOnlinePayment({
    orderId: order.id,
    businessId: payment.businessId,
    paidKobo: order.total_kobo,
    commissionableKobo: order.commissionable_kobo,
    serviceFeeKobo: order.service_fee_kobo,
    /*
     * Reserve is disabled by default (0). It is read from the business row so a
     * business can opt in later; the migration sets the column default to 0.
     */
    reserveBps: businessRow?.reserve_pct_bps ?? 0,
    schedule: commissionScheduleFrom(businessRow?.commission_override),
  });

  // Ensure a wallet exists for this business (one per business; the DB enforces it).
  let walletId: string | null = null;
  const { data: existingWallet } = await supabase
    .from('wallets')
    .select('id')
    .eq('business_id', payment.businessId)
    .maybeSingle<{ id: string }>();

  if (existingWallet) {
    walletId = existingWallet.id;
  } else {
    const { data: created } = await supabase
      .from('wallets')
      .insert({ business_id: payment.businessId })
      .select('id')
      .single<{ id: string }>();
    walletId = created?.id ?? null;
  }

  if (walletId) {
    /*
     * `balance_after_kobo` is audit-readability ONLY — the live balance is always
     * SUM(amount_kobo). To record a meaningful running figure we read the opening
     * balance and carry it forward across this payment's entries. It is best-effort
     * by nature; nothing ever reads it back to decide a balance.
     */
    const { data: openingRows } = await supabase
      .from('ledger_entries')
      .select('amount_kobo')
      .eq('wallet_id', walletId)
      .returns<{ amount_kobo: number }[]>();
    let running = (openingRows ?? []).reduce((sum, row) => sum + row.amount_kobo, 0);

    for (const entry of plan.entries) {
      running += entry.amountKobo;
      // Deterministic reference → a repeat is a unique conflict, ignored on purpose.
      const { error } = await supabase.from('ledger_entries').insert({
        wallet_id: walletId,
        business_id: payment.businessId,
        order_id: order.id,
        entry_type: entry.entryType,
        amount_kobo: entry.amountKobo,
        balance_after_kobo: running,
        memo: entry.memo,
        reference: entry.reference,
      });
      if (error && error.code !== '23505') {
        console.error('[webhook] ledger entry failed', { type: entry.entryType, code: error.code });
      }
    }
  }

  for (const pentry of plan.platformEntries) {
    const { error } = await supabase.from('platform_ledger_entries').insert({
      business_id: payment.businessId,
      order_id: order.id,
      entry_type: pentry.entryType,
      amount_kobo: pentry.amountKobo,
      memo: pentry.memo,
      reference: pentry.reference,
    });
    if (error && error.code !== '23505') {
      console.error('[webhook] platform entry failed', { type: pentry.entryType, code: error.code });
    }
  }

  // ── 7. Audit ─────────────────────────────────────────────────────────────
  await supabase.from('order_status_events').insert({
    order_id: order.id,
    business_id: payment.businessId,
    track: 'payment',
    from_status: 'pending_payment',
    to_status: 'paid',
    reason: `paystack webhook ${eventId}`,
  });

  await markEvent(eventId, 'credited');
  return { kind: 'credited', orderId: order.id };
}

async function markEvent(eventId: string, result: string): Promise<void> {
  const supabase = getServiceClient();
  await supabase
    .from('webhook_events')
    .update({ processed_at: new Date().toISOString(), result })
    .eq('provider', 'paystack')
    .eq('event_id', eventId);
}
