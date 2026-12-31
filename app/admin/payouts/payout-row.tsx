'use client';

import { useActionState } from 'react';
import { approvePayoutAction, failPayoutAction } from './actions';

/** The status pill's data-status value, so colour + word stay paired. */
function statusKey(status: string): 'paid' | 'failed' | 'other' {
  if (status === 'paid') return 'paid';
  if (status === 'failed') return 'failed';
  return 'other';
}

export interface PayoutRowView {
  readonly id: string;
  readonly businessName: string;
  readonly amountFormatted: string;
  readonly status: string;
  readonly requestedAt: string;
  readonly failureReason: string;
}

const initial = { status: 'idle' as const, message: null as string | null };

export function PayoutRow({ payout }: { payout: PayoutRowView }) {
  const [approveState, approveAction, approving] = useActionState(approvePayoutAction, initial);
  const [failState, failAction, failing] = useActionState(failPayoutAction, initial);

  const actionable = payout.status === 'requested';

  return (
    <li className="vha-payout">
      <div className="vha-payout-top">
        <span>
          <span className="vha-payout-name">{payout.businessName}</span>
          <span className="vha-payout-date">{payout.requestedAt}</span>
        </span>
        <span className="vha-payout-right">
          <span className="vha-payout-amount">{payout.amountFormatted}</span>
          <span className="vha-badge" data-status={statusKey(payout.status)}>
            {payout.status}
          </span>
        </span>
      </div>

      {payout.failureReason !== '' && (
        <p className="vha-payout-failure">{payout.failureReason}</p>
      )}

      {actionable && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <form action={approveAction}>
            <input type="hidden" name="payoutId" value={payout.id} />
            <button type="submit" disabled={approving} className="vha-btn vha-btn-primary">
              {approving ? 'Sending…' : 'Approve and send'}
            </button>
          </form>
          <form action={failAction} className="vha-payout-form">
            <input type="hidden" name="payoutId" value={payout.id} />
            <input
              name="reason"
              placeholder="Failure reason"
              aria-label="Failure reason"
              className="vha-input vha-payout-reason"
            />
            <button type="submit" disabled={failing} className="vha-btn vha-btn-secondary">
              {failing ? 'Saving…' : 'Mark failed'}
            </button>
          </form>
        </div>
      )}

      {approveState.message !== null && (
        <p
          className="vha-state"
          role={approveState.status === 'error' ? 'alert' : 'status'}
          data-tone={approveState.status === 'error' ? 'error' : 'ok'}
        >
          {approveState.message}
        </p>
      )}
      {failState.message !== null && (
        <p
          className="vha-state"
          role={failState.status === 'error' ? 'alert' : 'status'}
          data-tone={failState.status === 'error' ? 'error' : 'ok'}
        >
          {failState.message}
        </p>
      )}
    </li>
  );
}
