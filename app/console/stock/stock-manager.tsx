'use client';

/**
 * Stock screen (FR-048 – FR-050).
 *
 * Two states per item, and the distinction is the whole point:
 *
 *   **Not tracked** — unlimited. Most menu items are this. Showing a quantity here
 *   would invite a manager to "adjust" a number that has no meaning.
 *
 *   **Tracked** — has a real quantity and an optional low-stock threshold.
 *
 * The adjustment form asks for a signed delta and a reason, because that is what the
 * audit trail needs (FR-049). Asking for "the new number" instead would produce a
 * history of absolute values with no idea how they changed.
 */

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { adjustStockAction, setStockTrackingAction } from '../menu/actions';
import { initialMenuState } from '../menu/state';

export interface StockItemView {
  readonly id: string;
  readonly name: string;
  readonly categoryName: string;
  readonly isStockTracked: boolean;
  readonly stockQty: number;
  readonly lowStockThreshold: number;
  readonly lowStockAlertedAt: string | null;
}

export interface AdjustmentView {
  readonly id: string;
  readonly itemName: string;
  readonly delta: number;
  readonly reason: string;
  readonly note: string;
  readonly createdAt: string;
}

const REASON_LABELS: Record<string, string> = {
  delivery: 'Delivery / restock',
  wastage: 'Wastage / spoilage',
  count_correction: 'Count correction',
  sale: 'Sale',
  reversal: 'Reversal',
};

export function StockManager({
  items,
  recentAdjustments,
  canOpenMenu,
}: {
  items: readonly StockItemView[];
  recentAdjustments: readonly AdjustmentView[];
  /** Whether the empty-state link to the Menu page may be shown (`menu.edit`). */
  canOpenMenu: boolean;
}) {
  const tracked = items.filter((item) => item.isStockTracked);
  const lowCount = tracked.filter(
    (item) => item.lowStockThreshold > 0 && item.stockQty <= item.lowStockThreshold,
  ).length;

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      {lowCount > 0 && (
        <p
          role="status"
          style={{
            margin: 0,
            padding: '0.75rem 1rem',
            background: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning-border)',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: 'var(--color-warning)',
          }}
        >
          <strong>
            {lowCount} {lowCount === 1 ? 'item is' : 'items are'} low or out of stock.
          </strong>{' '}
          Items at zero are not orderable by customers.
        </p>
      )}

      <section>
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.125rem' }}>
          Items
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {items.length} total · {tracked.length} stock-tracked
          </span>
        </h2>

        {items.length === 0 ? (
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            No items yet.{' '}
            {canOpenMenu ? (
              <>
                Items are added on the{' '}
                <Link href="/console/menu" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                  Menu
                </Link>{' '}
                page.
              </>
            ) : (
              'Ask the owner to add items on the Menu page.'
            )}
          </p>
        ) : (
          <div
            style={{
              border: '1px solid var(--color-border)',
              borderRadius: 10,
              overflow: 'hidden',
              background: '#ffffff',
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ background: 'var(--color-bg)', textAlign: 'left' }}>
                  <th style={thStyle}>Item</th>
                  <th style={thStyle}>Stock</th>
                  <th style={thStyle}>Tracking</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <StockRow key={item.id} item={item} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.125rem' }}>Recent adjustments</h2>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          Every adjustment is recorded permanently with who made it and why. Entries cannot
          be edited or deleted — record a correcting entry instead.
        </p>

        {recentAdjustments.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            No adjustments recorded yet.
          </p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.375rem' }}>
            {recentAdjustments.map((adjustment) => (
              <li
                key={adjustment.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  padding: '0.5rem 0.75rem',
                  border: '1px solid var(--color-border)',
                  borderRadius: 6,
                  fontSize: '0.8125rem',
                  background: '#ffffff',
                }}
              >
                <span>
                  <strong>{adjustment.itemName}</strong>{' '}
                  <span
                    style={{
                      color: adjustment.delta > 0 ? 'var(--color-success)' : 'var(--color-danger)',
                      fontWeight: 600,
                    }}
                  >
                    {adjustment.delta > 0 ? '+' : ''}
                    {adjustment.delta}
                  </span>{' '}
                  · {REASON_LABELS[adjustment.reason] ?? adjustment.reason}
                  {adjustment.note !== '' && (
                    <span style={{ color: 'var(--color-text-subtle)' }}> — {adjustment.note}</span>
                  )}
                </span>
                <span style={{ color: 'var(--color-text-subtle)', whiteSpace: 'nowrap' }}>
                  {formatTimestamp(adjustment.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StockRow({ item }: { item: StockItemView }) {
  const [adjusting, setAdjusting] = useState(false);

  const soldOut = item.isStockTracked && item.stockQty <= 0;
  const low =
    item.isStockTracked && item.lowStockThreshold > 0 && item.stockQty <= item.lowStockThreshold;

  return (
    <tr style={{ borderTop: '1px solid var(--color-border)', verticalAlign: 'top' }}>
      <td style={tdStyle}>
        <span style={{ fontWeight: 600 }}>{item.name}</span>
        <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
          {item.categoryName}
        </span>
      </td>

      <td style={tdStyle}>
        {item.isStockTracked ? (
          <>
            <span
              style={{
                fontWeight: 600,
                color: soldOut ? 'var(--color-danger)' : low ? '#b45309' : 'var(--color-text)',
              }}
            >
              {item.stockQty}
            </span>
            {soldOut && <span style={{ marginLeft: '0.5rem', color: 'var(--color-danger)', fontSize: '0.75rem' }}>sold out</span>}
            {!soldOut && low && (
              <span style={{ marginLeft: '0.5rem', color: '#b45309', fontSize: '0.75rem' }}>low</span>
            )}
            {item.lowStockThreshold > 0 && (
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                alerts at {item.lowStockThreshold}
              </span>
            )}
          </>
        ) : (
          <span style={{ color: 'var(--color-text-subtle)' }}>Not tracked — unlimited</span>
        )}

        {adjusting && (
          <div style={{ marginTop: '0.5rem' }}>
            <AdjustForm
              itemId={item.id}
              currentQty={item.stockQty}
              onDone={() => setAdjusting(false)}
            />
          </div>
        )}
      </td>

      <td style={tdStyle}>
        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
          <TrackToggle
            itemId={item.id}
            isTracked={item.isStockTracked}
            threshold={item.lowStockThreshold}
          />
          {item.isStockTracked && !adjusting && (
            <button
              type="button"
              onClick={() => setAdjusting(true)}
              style={{
                padding: '0.25rem 0.5rem',
                background: '#ffffff',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 5,
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Adjust
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function AdjustForm({
  itemId,
  currentQty,
  onDone,
}: {
  itemId: string;
  currentQty: number;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(adjustStockAction, initialMenuState);

  return (
    <form action={action} style={{ display: 'grid', gap: '0.375rem', maxWidth: '22rem' }}>
      <input type="hidden" name="itemId" value={itemId} />

      <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
        <div style={{ flex: '0 0 5rem' }}>
          <label htmlFor={`delta-${itemId}`} style={miniLabelStyle}>
            Change
          </label>
          <input
            id={`delta-${itemId}`}
            name="delta"
            inputMode="numeric"
            placeholder="-2"
            required
            aria-invalid={state.fieldErrors['delta'] ? true : undefined}
            style={smallInput(Boolean(state.fieldErrors['delta']))}
          />
        </div>

        <div style={{ flex: '1 1 8rem' }}>
          <label htmlFor={`reason-${itemId}`} style={miniLabelStyle}>
            Reason
          </label>
          <select id={`reason-${itemId}`} name="reason" required style={smallInput(false)}>
            <option value="delivery">Delivery / restock</option>
            <option value="wastage">Wastage / spoilage</option>
            <option value="count_correction">Count correction</option>
          </select>
        </div>
      </div>

      <div>
        <label htmlFor={`note-${itemId}`} style={miniLabelStyle}>
          Note (optional)
        </label>
        <input
          id={`note-${itemId}`}
          name="note"
          placeholder="Dropped a tray"
          style={smallInput(Boolean(state.fieldErrors['note']))}
        />
      </div>

      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
        Currently {currentQty}. Use a negative number for wastage.
      </p>

      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.75rem',
            padding: '0.375rem 0.5rem',
            borderRadius: 4,
            background: state.status === 'error' ? 'var(--color-danger-bg)' : 'var(--color-success-bg)',
            border: `1px solid ${state.status === 'error' ? 'var(--color-danger-border)' : 'var(--color-success-border)'}`,
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.375rem' }}>
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.25rem 0.5rem',
            background: 'var(--color-accent)',
            color: '#ffffff',
            border: 'none',
            borderRadius: 5,
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: pending ? 'not-allowed' : 'pointer',
          }}
        >
          {pending ? 'Recording…' : 'Record'}
        </button>
        <button
          type="button"
          onClick={onDone}
          style={{
            padding: '0.25rem 0.5rem',
            background: '#ffffff',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 5,
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Close
        </button>
      </div>
    </form>
  );
}

function TrackToggle({
  itemId,
  isTracked,
  threshold,
}: {
  itemId: string;
  isTracked: boolean;
  threshold: number;
}) {
  const [state, action, pending] = useActionState(setStockTrackingAction, initialMenuState);
  const [thresholdValue, setThresholdValue] = useState(String(threshold));

  return (
    <form action={action} style={{ display: 'flex', gap: '0.25rem', alignItems: 'center', flexWrap: 'wrap' }}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="track" value={isTracked ? 'false' : 'true'} />

      {!isTracked && (
        <input
          name="threshold"
          inputMode="numeric"
          placeholder="Alert at"
          value={thresholdValue}
          onChange={(event) => setThresholdValue(event.target.value)}
          aria-label="Low stock threshold"
          style={{ ...smallInput(false), width: '5rem' }}
        />
      )}
      {isTracked && <input type="hidden" name="threshold" value={threshold} />}

      <button
        type="submit"
        disabled={pending}
        style={{
          padding: '0.25rem 0.5rem',
          background: '#ffffff',
          border: '1px solid var(--color-border-strong)',
          borderRadius: 5,
          fontSize: '0.75rem',
          fontWeight: 600,
          cursor: pending ? 'not-allowed' : 'pointer',
          color: isTracked ? 'var(--color-danger)' : 'var(--color-success)',
        }}
      >
        {isTracked ? 'Stop tracking' : 'Track stock'}
      </button>

      {state.status === 'error' && state.message !== null && (
        <span role="alert" style={{ fontSize: '0.75rem', color: 'var(--color-danger)' }}>
          {state.message}
        </span>
      )}
    </form>
  );
}

/** Server-render-safe timestamp: no locale, so server and client cannot disagree. */
function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(
    date.getUTCHours(),
  )}:${pad(date.getUTCMinutes())} UTC`;
}

const thStyle: React.CSSProperties = {
  padding: '0.5rem 0.75rem',
  fontSize: '0.75rem',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  color: 'var(--color-text-subtle)',
  borderBottom: '1px solid var(--color-border)',
};

const tdStyle: React.CSSProperties = {
  padding: '0.75rem',
  verticalAlign: 'top',
};

const miniLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.6875rem',
  fontWeight: 600,
  color: 'var(--color-text-muted)',
  marginBottom: '0.125rem',
};

function smallInput(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.3125rem 0.4375rem',
    border: `1px solid ${invalid ? '#dc2626' : 'var(--color-border-strong)'}`,
    borderRadius: 5,
    fontSize: '0.8125rem',
    width: '100%',
    fontFamily: 'inherit',
    background: '#ffffff',
  };
}
