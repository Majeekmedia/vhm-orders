'use server';

/**
 * Payout execution (FR-035, FR-036).
 *
 * Platform-only, MFA-gated, same guard as every admin action. Approving a payout
 * creates a Paystack transfer; the ledger records a `payout` debit when the transfer
 * succeeds, and a `payout_reversal` credit when it fails (the hold is released).
 *
 * The payout id is the Paystack transfer reference, so a retried approval cannot
 * create a second transfer.
 */

import { revalidatePath } from 'next/cache';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { getServiceClient } from '@/lib/supabase';
import { initiateTransfer } from '@/lib/paystack';
import { loadWallet } from '@/lib/wallet';

export interface PayoutActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
}

async function platformGuard(): Promise<
  { ok: true; actorId: string } | { ok: false; state: PayoutActionState }
> {
  const user = await getSignedInUser();
  if (!user) return { ok: false, state: { status: 'error', message: 'Not signed in.' } };
  const actor = await getPlatformActor();
  if (!actor) return { ok: false, state: { status: 'error', message: 'Not permitted.' } };
  const assurance = await getAssuranceState();
  if (mfaApplies(assurance) && !isAssuranceSatisfied(assurance)) {
    return { ok: false, state: { status: 'error', message: 'Two-factor authentication is required.' } };
  }
  return { ok: true, actorId: actor.userId };
}

/** Approve a requested payout and attempt the Paystack transfer (FR-035). */
export async function approvePayoutAction(
  _previous: PayoutActionState,
  formData: FormData,
): Promise<PayoutActionState> {
  const guard = await platformGuard();
  if (!guard.ok) return guard.state;

  const payoutId = String(formData.get('payoutId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(payoutId)) return { status: 'error', message: 'Unknown payout.' };

  const supabase = getServiceClient();

  const { data: payout } = await supabase
    .from('payouts')
    .select('id, business_id, amount_kobo, status, bank_account_id')
    .eq('id', payoutId)
    .maybeSingle<{
      id: string;
      business_id: string;
      amount_kobo: number;
      status: string;
      bank_account_id: string | null;
    }>();

  if (!payout) return { status: 'error', message: 'That payout does not exist.' };
  if (payout.status !== 'requested') {
    return { status: 'error', message: `This payout is ${payout.status}, not requestable.` };
  }

  const wallet = await loadWallet(payout.business_id);
  if (payout.amount_kobo > wallet.availableKobo) {
    return { status: 'error', message: 'The business no longer has enough available balance.' };
  }

  let recipientCode = '';
  if (payout.bank_account_id) {
    const { data: account } = await supabase
      .from('bank_accounts')
      .select('recipient_code')
      .eq('id', payout.bank_account_id)
      .maybeSingle<{ recipient_code: string }>();
    recipientCode = account?.recipient_code ?? '';
  } else {
    const { data: account } = await supabase
      .from('bank_accounts')
      .select('recipient_code')
      .eq('business_id', payout.business_id)
      .eq('is_default', true)
      .maybeSingle<{ recipient_code: string }>();
    recipientCode = account?.recipient_code ?? '';
  }

  if (recipientCode === '') {
    return { status: 'error', message: 'The business has no bank recipient to pay to.' };
  }

  // First mark it processing so a double-click cannot start two transfers.
  const { data: claimed } = await supabase
    .from('payouts')
    .update({ status: 'processing', approved_by: guard.actorId })
    .eq('id', payout.id)
    .eq('status', 'requested')
    .select('id')
    .maybeSingle<{ id: string }>();

  if (!claimed) return { status: 'error', message: 'This payout was just taken by another admin.' };

  const transfer = await initiateTransfer({
    amountKobo: payout.amount_kobo,
    recipientCode,
    reference: payout.id,
    reason: 'Village Headmaster payout',
  });

  if (!transfer.ok) {
    // Transfer could not be created: put it back to `requested` so it can be retried.
    await supabase
      .from('payouts')
      .update({ status: 'requested', failure_reason: transfer.error.slice(0, 500) })
      .eq('id', payout.id);
    revalidatePath('/admin/payouts');
    return { status: 'error', message: `Transfer failed: ${transfer.error}` };
  }

  // Record the payout debit against the ledger.
  const walletId = await ensureWallet(payout.business_id);
  if (walletId) {
    const { data: opening } = await supabase
      .from('ledger_entries')
      .select('amount_kobo')
      .eq('wallet_id', walletId)
      .returns<{ amount_kobo: number }[]>();
    const running =
      (opening ?? []).reduce((sum, row) => sum + row.amount_kobo, 0) - payout.amount_kobo;

    const { error: ledgerError } = await supabase.from('ledger_entries').insert({
      wallet_id: walletId,
      business_id: payout.business_id,
      payout_id: payout.id,
      entry_type: 'payout',
      amount_kobo: -payout.amount_kobo,
      balance_after_kobo: running,
      memo: 'Payout to business',
      reference: `payout:${payout.id}`,
    });
    if (ledgerError && ledgerError.code !== '23505') {
      console.error('[payout] ledger debit failed', { code: ledgerError.code });
    }
  }

  await supabase
    .from('payouts')
    .update({ status: 'paid', provider_ref: transfer.providerRef, processed_at: new Date().toISOString() })
    .eq('id', payout.id);

  revalidatePath('/admin/payouts');
  return { status: 'ok', message: 'Payout sent and recorded.' };
}

/** Mark a payout failed and reverse it in the ledger (FR-035). */
export async function failPayoutAction(
  _previous: PayoutActionState,
  formData: FormData,
): Promise<PayoutActionState> {
  const guard = await platformGuard();
  if (!guard.ok) return guard.state;

  const payoutId = String(formData.get('payoutId') ?? '').trim();
  const reason = String(formData.get('reason') ?? '').trim().slice(0, 500);
  if (!/^[0-9a-f-]{36}$/i.test(payoutId)) return { status: 'error', message: 'Unknown payout.' };

  const supabase = getServiceClient();
  const { data: payout } = await supabase
    .from('payouts')
    .select('id, business_id, amount_kobo, status')
    .eq('id', payoutId)
    .maybeSingle<{ id: string; business_id: string; amount_kobo: number; status: string }>();

  if (!payout) return { status: 'error', message: 'That payout does not exist.' };
  if (payout.status === 'paid' || payout.status === 'failed') {
    return { status: 'error', message: `This payout is already ${payout.status}.` };
  }

  // If a payout debit exists, append a compensating credit so the balance is restored.
  const walletId = await ensureWallet(payout.business_id);
  if (walletId) {
    const { data: debits } = await supabase
      .from('ledger_entries')
      .select('id')
      .eq('payout_id', payout.id)
      .eq('entry_type', 'payout')
      .returns<{ id: string }[]>();

    if ((debits ?? []).length > 0) {
      const { data: opening } = await supabase
        .from('ledger_entries')
        .select('amount_kobo')
        .eq('wallet_id', walletId)
        .returns<{ amount_kobo: number }[]>();
      const running =
        (opening ?? []).reduce((sum, row) => sum + row.amount_kobo, 0) + payout.amount_kobo;

      await supabase.from('ledger_entries').insert({
        wallet_id: walletId,
        business_id: payout.business_id,
        payout_id: payout.id,
        entry_type: 'payout_reversal',
        amount_kobo: payout.amount_kobo,
        balance_after_kobo: running,
        memo: `Payout failed: ${reason || 'no reason given'}`,
        reference: `payout_reversal:${payout.id}`,
      });
    }
  }

  await supabase
    .from('payouts')
    .update({ status: 'failed', failure_reason: reason, processed_at: new Date().toISOString() })
    .eq('id', payout.id);

  revalidatePath('/admin/payouts');
  return { status: 'ok', message: 'Payout marked failed and reversed in the ledger.' };
}

async function ensureWallet(businessId: string): Promise<string | null> {
  const supabase = getServiceClient();
  const { data: existing } = await supabase
    .from('wallets')
    .select('id')
    .eq('business_id', businessId)
    .maybeSingle<{ id: string }>();
  if (existing) return existing.id;
  const { data: created } = await supabase
    .from('wallets')
    .insert({ business_id: businessId })
    .select('id')
    .single<{ id: string }>();
  return created?.id ?? null;
}
