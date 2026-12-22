'use server';

/**
 * Payout request (FR-033).
 *
 * A payout may only be requested for available balance at or above the business's
 * minimum. The check is re-run here against the ledger — the client cannot be trusted
 * with a pre-computed "available" figure, and a stale page is exactly how a payout
 * above the balance gets requested.
 */

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { getServiceClient } from '@/lib/supabase';
import { loadWallet } from '@/lib/wallet';
import { checkPayoutAllowed } from '@/lib/ledger';
import { parseNairaToKobo } from '@/lib/naira';

export interface PayoutRequestState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
}

export async function requestPayoutAction(
  _previous: PayoutRequestState,
  formData: FormData,
): Promise<PayoutRequestState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.' };

  if (!allows(context.actor, 'payout.request')) {
    return { status: 'error', message: 'Your role cannot request a payout.' };
  }

  const rawAmount = String(formData.get('amountNaira') ?? '').trim();
  const amountKobo = parseNairaToKobo(rawAmount);
  if (amountKobo === null) {
    return { status: 'error', message: 'Enter an amount in naira, such as 5000 or 5000.50.' };
  }

  const wallet = await loadWallet(context.business.id);
  const decision = checkPayoutAllowed({
    amountKobo,
    availableKobo: wallet.availableKobo,
    minimumKobo: wallet.minimumPayoutKobo,
  });
  if (!decision.ok) {
    return { status: 'error', message: decision.reason };
  }

  const supabase = getServiceClient();
  const { error } = await supabase.from('payouts').insert({
    business_id: context.business.id,
    amount_kobo: amountKobo,
    status: 'requested',
    requested_by: context.actor.userId,
  });

  if (error) {
    console.error('[wallet] payout request failed', { code: error.code });
    return { status: 'error', message: 'Could not record the payout request. Please try again.' };
  }

  revalidatePath('/console/wallet');
  return { status: 'ok', message: 'Payout requested. It will be reviewed before payment.' };
}
