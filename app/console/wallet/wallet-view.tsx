'use client';

import { useActionState } from 'react';
import { requestPayoutAction } from './actions';
import { initialPayoutRequestState } from './state';

export interface WalletEntryRow {
  readonly id: string;
  readonly label: string;
  readonly amountFormatted: string;
  readonly positive: boolean;
  readonly memo: string;
  readonly createdAt: string;
}

export interface WalletViewProps {
  readonly businessId: string;
  readonly availableKobo: number;
  readonly availableFormatted: string;
  readonly heldFormatted: string;
  readonly totalOwedFormatted: string;
  readonly minimumPayoutFormatted: string;
  readonly minimumPayoutKobo: number;
  readonly canRequestPayout: boolean;
  readonly entries: readonly WalletEntryRow[];
}

export function WalletViewScreen(props: WalletViewProps) {
  const [state, action, pending] = useActionState(requestPayoutAction, initialPayoutRequestState);

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <section
        style={{
          display: 'grid',
          gap: '0.75rem',
          gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))',
        }}
      >
        <BalanceCard label="Available" value={props.availableFormatted} emphasis />
        <BalanceCard label="Held in reserve" value={props.heldFormatted} />
        <BalanceCard label="Total owed" value={props.totalOwedFormatted} />
      </section>

      {props.canRequestPayout && (
        <section
          style={{
            padding: '1rem',
            border: '1px solid var(--color-border)',
            borderRadius: 10,
            background: '#ffffff',
          }}
        >
          <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.0625rem' }}>Request a payout</h2>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
            Minimum {props.minimumPayoutFormatted}, and never more than your available balance.
          </p>
          <form action={action} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              name="amountNaira"
              inputMode="decimal"
              placeholder="5000"
              aria-label="Payout amount in naira"
              style={{
                padding: '0.5rem 0.625rem',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 6,
                fontSize: '0.875rem',
                width: '10rem',
              }}
            />
            <button
              type="submit"
              disabled={pending || props.availableKobo < props.minimumPayoutKobo}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: 6,
                border: 'none',
                background: props.availableKobo < props.minimumPayoutKobo ? 'var(--color-border-strong)' : 'var(--color-text)',
                color: '#ffffff',
                fontSize: '0.875rem',
                fontWeight: 600,
                cursor:
                  pending || props.availableKobo < props.minimumPayoutKobo ? 'not-allowed' : 'pointer',
              }}
            >
              {pending ? 'Requesting…' : 'Request payout'}
            </button>
          </form>
          {props.availableKobo < props.minimumPayoutKobo && (
            <p style={{ margin: '0.5rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
              Your available balance is below the minimum payout.
            </p>
          )}
          {state.message !== null && (
            <p
              role={state.status === 'error' ? 'alert' : 'status'}
              style={{
                margin: '0.75rem 0 0',
                fontSize: '0.8125rem',
                color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
              }}
            >
              {state.message}
            </p>
          )}
        </section>
      )}

      <section>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.0625rem' }}>Statement</h2>
        {props.entries.length === 0 ? (
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
            No ledger entries yet. The first online payment will appear here.
          </p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
            {props.entries.map((entry) => (
              <li
                key={entry.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  padding: '0.625rem 0.875rem',
                  border: '1px solid var(--color-border)',
                  borderRadius: 8,
                  background: '#ffffff',
                }}
              >
                <span>
                  <span style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600 }}>
                    {entry.label}
                  </span>
                  <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                    {entry.memo} · {entry.createdAt}
                  </span>
                </span>
                <span
                  style={{
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    fontSize: '0.875rem',
                    color: entry.positive ? 'var(--color-success)' : 'var(--color-danger)',
                  }}
                >
                  {entry.amountFormatted}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function BalanceCard({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div
      style={{
        padding: '1rem',
        border: `1px solid ${emphasis ? 'var(--color-text)' : 'var(--color-border)'}`,
        borderRadius: 10,
        background: '#ffffff',
      }}
    >
      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)', fontWeight: 600 }}>{label}</p>
      <p
        style={{
          margin: '0.25rem 0 0',
          fontSize: '1.25rem',
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </p>
    </div>
  );
}
