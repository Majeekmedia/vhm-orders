'use client';

import { useActionState } from 'react';
import { approvePayoutAction, failPayoutAction } from './actions';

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
    <li
      style={{
        padding: '0.875rem 1rem',
        border: '1px solid #e2e8f0',
        borderRadius: 8,
        background: '#ffffff',
        display: 'grid',
        gap: '0.5rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        <span>
          <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9375rem' }}>
            {payout.businessName}
          </span>
          <span style={{ display: 'block', fontSize: '0.75rem', color: '#64748b' }}>
            {payout.requestedAt}
          </span>
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {payout.amountFormatted}
          </span>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              padding: '0.125rem 0.5rem',
              borderRadius: 999,
              background: payout.status === 'paid' ? '#dcfce7' : payout.status === 'failed' ? '#fee2e2' : '#f1f5f9',
              color: payout.status === 'paid' ? '#166534' : payout.status === 'failed' ? '#991b1b' : '#334155',
            }}
          >
            {payout.status}
          </span>
        </span>
      </div>

      {payout.failureReason !== '' && (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: '#991b1b' }}>
          {payout.failureReason}
        </p>
      )}

      {actionable && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <form action={approveAction}>
            <input type="hidden" name="payoutId" value={payout.id} />
            <button
              type="submit"
              disabled={approving}
              style={{
                padding: '0.4rem 0.875rem',
                border: 'none',
                borderRadius: 6,
                background: '#0f172a',
                color: '#ffffff',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: approving ? 'not-allowed' : 'pointer',
              }}
            >
              {approving ? 'Sending…' : 'Approve and send'}
            </button>
          </form>
          <form action={failAction} style={{ display: 'flex', gap: '0.5rem' }}>
            <input type="hidden" name="payoutId" value={payout.id} />
            <input
              name="reason"
              placeholder="Failure reason"
              aria-label="Failure reason"
              style={{
                padding: '0.4rem 0.625rem',
                border: '1px solid #cbd5e1',
                borderRadius: 6,
                fontSize: '0.8125rem',
                width: '12rem',
              }}
            />
            <button
              type="submit"
              disabled={failing}
              style={{
                padding: '0.4rem 0.875rem',
                border: '1px solid #cbd5e1',
                borderRadius: 6,
                background: '#ffffff',
                color: '#334155',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: failing ? 'not-allowed' : 'pointer',
              }}
            >
              {failing ? 'Saving…' : 'Mark failed'}
            </button>
          </form>
        </div>
      )}

      {approveState.message !== null && (
        <p
          role={approveState.status === 'error' ? 'alert' : 'status'}
          style={{
            margin: 0,
            fontSize: '0.8125rem',
            color: approveState.status === 'error' ? '#991b1b' : '#166534',
          }}
        >
          {approveState.message}
        </p>
      )}
      {failState.message !== null && (
        <p
          role={failState.status === 'error' ? 'alert' : 'status'}
          style={{
            margin: 0,
            fontSize: '0.8125rem',
            color: failState.status === 'error' ? '#991b1b' : '#166534',
          }}
        >
          {failState.message}
        </p>
      )}
    </li>
  );
}
