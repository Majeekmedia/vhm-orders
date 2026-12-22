/**
 * Paystack integration (FR-027, FR-028, NFR-005).
 *
 * ## What this module owns
 *
 *   - **Signature verification** of a webhook over the *raw* request body
 *     (HMAC-SHA512, constant-time compare). This is the only thing that proves a
 *     webhook is genuine. `x-paystack-signature` is what Paystack sends today; the
 *     newer `Paystack-Signature` header is also accepted.
 *   - **Transaction initialise**: server-side only, never exposing the secret key.
 *   - **Reconciliation**: given a webhook's `data`, decide — purely — whether it
 *     confirms our order, is a duplicate, is for the wrong amount/currency, or is
 *     for a payment we do not know.
 *
 * ## The one rule that matters
 *
 * FR-027: a payment is confirmed **only** by a verified webhook, never by the
 * browser's return page. The callback URL is a convenience for the guest; it carries
 * no authority. `lib/payment-webhook.ts` is the only code path that can move an
 * order to `paid`.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

// ── Webhook signature ───────────────────────────────────────────────────────

/**
 * Which secret verifies an incoming webhook signature.
 *
 * Paystack's test-mode dashboard shows only the Test Secret Key, Test Public Key,
 * Test Callback URL and Test Webhook URL — **no separate signing secret**. In that
 * case the webhook is signed with the secret key itself (`x-paystack-signature` is
 * HMAC-SHA512 of the raw body with the secret key). When Paystack does show a
 * `whsec_...` signing secret (newer `Paystack-Signature` header), that takes priority.
 *
 * Empty strings count as absent: `??` alone would let a bare `PAYSTACK_WEBHOOK_SECRET=`
 * in .env win over a configured secret key and wrongly disable the webhook.
 */
export function resolveWebhookSecret(env: {
  readonly webhookSecret?: string | undefined;
  readonly secretKey?: string | undefined;
}): string {
  const webhook = (env.webhookSecret ?? '').trim();
  if (webhook !== '') return webhook;
  return (env.secretKey ?? '').trim();
}

/**
 * Verify the `x-paystack-signature` header against the raw body.
 *
 * `rawBody` must be the exact bytes received — not a re-serialised object. A
 * JSON parse/re-stringify round trip can reorder keys or change whitespace and the
 * HMAC would no longer match (Paystack's docs call this out explicitly).
 *
 * Returns false for any malformed input rather than throwing: a bad signature is a
 * refusal, not a crash.
 */
export function verifyPaystackSignature(
  rawBody: string | Buffer,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  if (!/^[0-9a-f]{128}$/i.test(signature)) return false;

  const hmac = createHmac('sha512', secret);
  hmac.update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody);
  const expected = hmac.digest();

  let provided: Buffer;
  try {
    provided = Buffer.from(signature, 'hex');
  } catch {
    return false;
  }
  if (provided.length !== expected.length) return false;

  return timingSafeEqual(expected, provided);
}

/**
 * Verify the newer `Paystack-Signature` header (`t=<unix>,v1=<kid>:<hex>,...`).
 *
 * Per Paystack's docs: reject if `t` is more than 300 seconds from our clock,
 * compute HMAC-SHA512 over `t + '.' + rawBody` with the whole signing secret, and
 * accept if any `v1` matches. Implemented so we work whichever header Paystack sends.
 */
export function verifyPaystackTimestampedSignature(
  rawBody: string | Buffer,
  header: string | null | undefined,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;

  let t: number | null = null;
  const signatures: string[] = [];

  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === 't') {
      if (t !== null || !/^[0-9]+$/.test(value)) return false;
      t = Number(value);
    } else if (key === 'v1') {
      const colon = value.indexOf(':');
      if (colon !== -1) signatures.push(value.slice(colon + 1));
    }
  }

  if (t === null || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - t) > 300) return false;

  const body = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  const expected = createHmac('sha512', secret).update(`${t}.`).update(body).digest();

  for (const hex of signatures) {
    if (!/^[0-9a-f]{128}$/i.test(hex)) continue;
    const candidate = Buffer.from(hex, 'hex');
    if (candidate.length === expected.length && timingSafeEqual(expected, candidate)) {
      return true;
    }
  }
  return false;
}

/**
 * Accept either signature scheme. A real webhook from Paystack carries one or the
 * other; accepting both means a change on Paystack's side does not silently break
 * confirmation.
 */
export function anyPaystackSignatureValid(args: {
  readonly rawBody: string | Buffer;
  readonly legacyHeader: string | null;
  readonly modernHeader: string | null;
  readonly secret: string;
  readonly nowSeconds?: number;
}): boolean {
  if (verifyPaystackSignature(args.rawBody, args.legacyHeader, args.secret)) return true;
  return verifyPaystackTimestampedSignature(
    args.rawBody,
    args.modernHeader,
    args.secret,
    args.nowSeconds,
  );
}

// ── Pure reconciliation: what does this webhook mean for our order? ────────

/** The subset of a Paystack `charge.success` payload this app reads. */
export interface PaystackChargeData {
  readonly reference?: string;
  readonly status?: string;
  readonly amount?: number; // kobo
  readonly currency?: string;
  readonly id?: number | string;
  readonly gateway_response?: string;
  readonly fees?: number | null;
  readonly metadata?: unknown;
}

export interface PaystackEvent {
  readonly event?: string;
  readonly data?: PaystackChargeData;
}

export interface OurPaymentRow {
  readonly id: string;
  readonly orderId: string;
  readonly businessId: string;
  readonly providerRef: string;
  readonly amountKobo: number;
  readonly currency: string;
  readonly status: string;
}

/**
 * The deterministic idempotency key for one webhook delivery (FR-028, NFR-005).
 *
 * Paystack's `data.id` (the transaction id) is stable across retries; fall back to
 * the reference if it is absent. Either way the SAME event produces the SAME
 * `event_id`, which is what makes the UNIQUE `(provider, event_id)` constraint turn
 * a retried delivery into a no-op.
 */
export function webhookEventId(event: PaystackEvent): string {
  const type = event.event ?? 'unknown';
  const data = event.data ?? {};
  const discriminator =
    data.id !== undefined && data.id !== null && String(data.id) !== ''
      ? String(data.id)
      : (data.reference ?? 'no-reference');
  return `${type}:${discriminator}`;
}

export type Reconciliation =
  | { readonly kind: 'confirm'; readonly payment: OurPaymentRow }
  | { readonly kind: 'duplicate'; readonly reason: string }
  | { readonly kind: 'quarantine'; readonly reason: string }
  | { readonly kind: 'ignore'; readonly reason: string };

/**
 * Decide what a verified webhook means for our records.
 *
 * Pure: takes the event, the payment row we already stored, and returns the
 * decision. The route handler turns the decision into one guarded update and one
 * ledger posting. This is where the FR-028 checks live, away from I/O:
 *
 *   - not a successful charge              → ignore
 *   - no matching payment row              → quarantine (we cannot credit what we
 *                                            cannot tie to an order)
 *   - payment already confirmed            → duplicate (idempotent)
 *   - amount or currency mismatch          → quarantine (a wrong amount is never
 *                                            credited — it is flagged for a human)
 *   - otherwise                            → confirm
 */
export function reconcileChargeSuccess(
  event: PaystackEvent,
  ourPayment: OurPaymentRow | null,
): Reconciliation {
  if (event.event !== 'charge.success') {
    return { kind: 'ignore', reason: `unhandled event ${event.event ?? 'unknown'}` };
  }

  const data = event.data ?? {};
  if (data.status !== 'success') {
    return { kind: 'ignore', reason: `charge not successful (${data.status ?? 'unknown'})` };
  }

  if (!ourPayment) {
    return { kind: 'quarantine', reason: 'no matching payment record for this reference' };
  }

  if (ourPayment.status === 'success') {
    return { kind: 'duplicate', reason: 'payment already confirmed' };
  }

  if (typeof data.amount !== 'number' || data.amount !== ourPayment.amountKobo) {
    return {
      kind: 'quarantine',
      reason: `amount mismatch: webhook ${String(data.amount)} vs stored ${ourPayment.amountKobo}`,
    };
  }

  if (typeof data.currency !== 'string' || data.currency !== ourPayment.currency) {
    return {
      kind: 'quarantine',
      reason: `currency mismatch: webhook ${String(data.currency)} vs stored ${ourPayment.currency}`,
    };
  }

  return { kind: 'confirm', payment: ourPayment };
}

// ── Transaction initialise (server-side only) ──────────────────────────────

export interface InitializeInput {
  readonly email: string;
  readonly amountKobo: number;
  readonly reference: string;
  readonly callbackUrl: string;
  readonly metadata?: Record<string, unknown>;
}

export type InitializeResult =
  | { readonly ok: true; readonly authorizationUrl: string; readonly reference: string }
  | { readonly ok: false; readonly error: string };

/**
 * Create a Paystack transaction and return the URL to send the guest to.
 *
 * The secret key stays on the server. `amountKobo` is passed as-is because Paystack
 * expects kobo (the integer minor unit) — no naira conversion happens here, which
 * removes a whole class of ×100 bug.
 */
export async function initializeTransaction(
  input: InitializeInput,
  secretKey: string = process.env['PAYSTACK_SECRET_KEY'] ?? '',
  fetcher: typeof fetch = fetch,
): Promise<InitializeResult> {
  if (!secretKey) {
    return { ok: false, error: 'Online payment is not configured.' };
  }
  if (!Number.isInteger(input.amountKobo) || input.amountKobo < 100) {
    // ₦1 is Paystack's practical minimum; anything lower is a bug upstream.
    return { ok: false, error: 'That amount cannot be paid online.' };
  }

  try {
    const response = await fetcher('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: input.email,
        amount: input.amountKobo,
        currency: 'NGN',
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata: input.metadata ?? {},
      }),
    });

    const payload = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; reference?: string };
    };

    if (!payload.status || !payload.data?.authorization_url) {
      return { ok: false, error: payload.message ?? 'Could not start the payment.' };
    }

    return {
      ok: true,
      authorizationUrl: payload.data.authorization_url,
      reference: payload.data.reference ?? input.reference,
    };
  } catch {
    return { ok: false, error: 'Could not reach the payment provider. Please try again.' };
  }
}

/** The Paystack reference for a given order's online payment. Deterministic. */
export function paystackReferenceForOrder(orderId: string): string {
  return `vhm-${orderId}`;
}

// ── Transfer (payouts, FR-035) ──────────────────────────────────────────────

export interface TransferInput {
  readonly amountKobo: number;
  readonly recipientCode: string;
  readonly reference: string;
  readonly reason?: string;
}

export type TransferResult =
  | { readonly ok: true; readonly providerRef: string; readonly transferCode: string }
  | { readonly ok: false; readonly error: string };

/**
 * Create a Paystack transfer to a business's bank recipient (FR-035).
 *
 * The `reference` is the payout id, so a retried approval cannot create a second
 * transfer — Paystack treats a duplicate reference as idempotent.
 */
export async function initiateTransfer(
  input: TransferInput,
  secretKey: string = process.env['PAYSTACK_SECRET_KEY'] ?? '',
  fetcher: typeof fetch = fetch,
): Promise<TransferResult> {
  if (!secretKey) return { ok: false, error: 'Payouts are not configured.' };
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
    return { ok: false, error: 'Invalid transfer amount.' };
  }
  if (!/^RCP_[A-Za-z0-9]+$/.test(input.recipientCode)) {
    return { ok: false, error: 'That bank account has no valid recipient code.' };
  }

  try {
    const response = await fetcher('https://api.paystack.co/transfer', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source: 'balance',
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reference: input.reference,
        ...(input.reason ? { reason: input.reason } : {}),
      }),
    });

    const payload = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: { reference?: string; transfer_code?: string; status?: string };
    };

    if (!payload.status || !payload.data) {
      return { ok: false, error: payload.message ?? 'The transfer could not be created.' };
    }

    return {
      ok: true,
      providerRef: payload.data.reference ?? input.reference,
      transferCode: payload.data.transfer_code ?? '',
    };
  } catch {
    return { ok: false, error: 'Could not reach the payment provider.' };
  }
}

