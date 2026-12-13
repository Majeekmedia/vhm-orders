'use client';

/**
 * Staff order board (FR-020, FR-021, FR-037).
 *
 * ## Why it is grouped by stage, not by table
 *
 * A kitchen works through a queue; it does not look up "table 4". Grouping by stage
 * means the accepted orders are together, the ones being cooked are together, and a new
 * order is the only thing in its column — which is exactly the thing that needs
 * attention.
 *
 * ## Why every button is a form
 *
 * These actions move real orders. A form POST cannot be triggered by a prefetch, a
 * stray image tag, or a link a staff member taps by accident while scrolling. The server
 * also refuses any transition not in the state machine, so a stale page cannot push an
 * order backwards.
 */

import { useActionState } from 'react';
import { formatNaira } from '@/lib/money';
import { advanceOrderAction, closeSessionAction } from './actions';
import { initialBoardState } from './state';

export interface BoardOrderView {
  readonly id: string;
  readonly reference: string;
  readonly fulfilmentStatus: string;
  readonly paymentStatus: string;
  readonly paymentMethod: string | null;
  readonly totalKobo: number;
  readonly customerName: string;
  readonly servicePointLabel: string | null;
  readonly venueName: string | null;
  readonly notes: string;
  readonly createdAt: string;
  readonly items: readonly {
    readonly id: string;
    readonly name: string;
    readonly qty: number;
    readonly unitPriceKobo: number;
    readonly variantName: string | null;
    readonly modifierNames: readonly string[];
    readonly stationName: string;
    readonly notes: string;
  }[];
}

export interface BoardSessionView {
  readonly id: string;
  readonly label: string;
  readonly venueName: string;
  readonly openedAt: string;
  readonly orderCount: number;
  readonly openOrderCount: number;
}

const STAGES: { key: string; label: string; hint: string }[] = [
  { key: 'new', label: 'New', hint: 'Waiting to be accepted' },
  { key: 'accepted', label: 'Accepted', hint: 'Not started yet' },
  { key: 'preparing', label: 'Preparing', hint: 'In the kitchen or bar' },
  { key: 'ready', label: 'Ready', hint: 'Waiting to be served' },
];

/** The single next action for each stage, so the board has one obvious button. */
const NEXT_ACTION: Record<string, { action: string; label: string; permissionHint: string }> = {
  new: { action: 'accept', label: 'Accept', permissionHint: 'order.accept' },
  accepted: { action: 'prepare', label: 'Start preparing', permissionHint: 'order.prepare' },
  preparing: { action: 'ready', label: 'Mark ready', permissionHint: 'order.ready' },
  ready: { action: 'serve', label: 'Served', permissionHint: 'order.serve' },
};

export function OrderBoard({
  orders,
  sessions,
  can,
}: {
  orders: readonly BoardOrderView[];
  sessions: readonly BoardSessionView[];
  can: { readonly recordCash: boolean; readonly closeSession: boolean };
}) {
  const byStage = new Map<string, BoardOrderView[]>();
  for (const order of orders) {
    const list = byStage.get(order.fulfilmentStatus) ?? [];
    list.push(order);
    byStage.set(order.fulfilmentStatus, list);
  }

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      {orders.length === 0 ? (
        <div
          style={{
            padding: '2.5rem 1.5rem',
            textAlign: 'center',
            border: '1px dashed #cbd5e1',
            borderRadius: 10,
            background: '#fff',
          }}
        >
          <p style={{ margin: '0 0 0.375rem', fontSize: '1rem', fontWeight: 600 }}>No open orders</p>
          <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
            When a guest orders from a table QR code, it appears here straight away.
          </p>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gap: '1rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(17rem, 1fr))',
            alignItems: 'start',
          }}
        >
          {STAGES.map((stage) => {
            const stageOrders = byStage.get(stage.key) ?? [];

            return (
              <section key={stage.key} style={{ minWidth: 0 }}>
                <h2 style={{ margin: '0 0 0.125rem', fontSize: '0.9375rem' }}>
                  {stage.label}{' '}
                  <span style={{ color: '#64748b', fontWeight: 400 }}>({stageOrders.length})</span>
                </h2>
                <p style={{ margin: '0 0 0.625rem', fontSize: '0.75rem', color: '#94a3b8' }}>
                  {stage.hint}
                </p>

                <div style={{ display: 'grid', gap: '0.625rem' }}>
                  {stageOrders.length === 0 && (
                    <p style={{ margin: 0, fontSize: '0.8125rem', color: '#cbd5e1' }}>Nothing here.</p>
                  )}
                  {stageOrders.map((order) => (
                    <OrderCard key={order.id} order={order} canRecordCash={can.recordCash} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {sessions.length > 0 && (
        <section>
          <h2 style={{ margin: '0 0 0.625rem', fontSize: '1rem' }}>Open tables</h2>
          <p style={{ margin: '0 0 0.625rem', fontSize: '0.8125rem', color: '#64748b' }}>
            A table can only have one open session. Close it to let the next guest start.
          </p>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            {sessions.map((session) => (
              <SessionRow key={session.id} session={session} canClose={can.closeSession} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function OrderCard({ order, canRecordCash }: { order: BoardOrderView; canRecordCash: boolean }) {
  const [state, action, pending] = useActionState(advanceOrderAction, initialBoardState);
  const next = NEXT_ACTION[order.fulfilmentStatus];

  return (
    <article
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        background: '#fff',
        padding: '0.875rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
        <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 700, fontFamily: 'ui-monospace, monospace' }}>
          {order.reference}
        </p>
        <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{formatNaira(order.totalKobo)}</span>
      </div>

      <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
        {[order.servicePointLabel, order.venueName].filter(Boolean).join(' · ') || 'No table'}
        {order.customerName !== '' && ` · ${order.customerName}`}
      </p>

      <ul style={{ margin: '0.625rem 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: '0.25rem' }}>
        {order.items.map((item) => (
          <li key={item.id} style={{ fontSize: '0.8125rem' }}>
            <span style={{ fontWeight: 600 }}>{item.qty}×</span> {item.name}
            {item.variantName !== null && (
              <span style={{ color: '#64748b' }}> ({item.variantName})</span>
            )}
            {item.modifierNames.length > 0 && (
              <span style={{ display: 'block', fontSize: '0.75rem', color: '#64748b', paddingLeft: '1.25rem' }}>
                + {item.modifierNames.join(', ')}
              </span>
            )}
            {item.notes !== '' && (
              <span style={{ display: 'block', fontSize: '0.75rem', color: '#b45309', paddingLeft: '1.25rem' }}>
                “{item.notes}”
              </span>
            )}
          </li>
        ))}
      </ul>

      {order.notes !== '' && (
        <p
          style={{
            margin: '0.5rem 0 0',
            padding: '0.375rem 0.5rem',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 5,
            fontSize: '0.75rem',
            color: '#78350f',
          }}
        >
          Order note: {order.notes}
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.375rem', marginTop: '0.625rem', flexWrap: 'wrap' }}>
        {next !== undefined && (
          <form action={action} style={{ display: 'inline' }}>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="action" value={next.action} />
            <button type="submit" disabled={pending} style={primarySmallStyle}>
              {pending ? '…' : next.label}
            </button>
          </form>
        )}

        {order.fulfilmentStatus === 'new' && (
          <form action={action} style={{ display: 'inline' }}>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="action" value="reject" />
            <button type="submit" disabled={pending} style={dangerSmallStyle}>
              Reject
            </button>
          </form>
        )}

        {/* Cash is recorded separately from fulfilment: a cash order is served before it
            is paid, so tying the two together would be wrong. */}
        {order.paymentStatus !== 'paid' && canRecordCash && (
          <form action={action} style={{ display: 'inline' }}>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="action" value="record_cash" />
            <button type="submit" disabled={pending} style={secondarySmallStyle}>
              Record cash
            </button>
          </form>
        )}

        {order.paymentStatus === 'paid' && (
          <span style={{ fontSize: '0.6875rem', color: '#166534', alignSelf: 'center', fontWeight: 600 }}>
            Paid {order.paymentMethod === 'cash' ? '(cash)' : ''}
          </span>
        )}
      </div>

      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: '0.375rem 0 0',
            fontSize: '0.75rem',
            color: state.status === 'error' ? '#991b1b' : '#166534',
          }}
        >
          {state.message}
        </p>
      )}
    </article>
  );
}

function SessionRow({ session, canClose }: { session: BoardSessionView; canClose: boolean }) {
  const [state, action, pending] = useActionState(closeSessionAction, initialBoardState);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.625rem 0.75rem',
        border: '1px solid #e2e8f0',
        borderRadius: 8,
        background: '#fff',
        flexWrap: 'wrap',
      }}
    >
      <div>
        <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600 }}>
          {session.label} <span style={{ fontSize: '0.75rem', fontWeight: 400, color: '#64748b' }}>· {session.venueName}</span>
        </p>
        <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
          {session.orderCount} {session.orderCount === 1 ? 'order' : 'orders'}
          {session.openOrderCount > 0 && ` · ${session.openOrderCount} still in progress`}
        </p>
        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: '0.25rem 0 0',
              fontSize: '0.75rem',
              color: state.status === 'error' ? '#991b1b' : '#166534',
            }}
          >
            {state.message}
          </p>
        )}
      </div>

      {canClose && (
        <form action={action}>
          <input type="hidden" name="sessionId" value={session.id} />
          <button
            type="submit"
            disabled={pending || session.openOrderCount > 0}
            title={session.openOrderCount > 0 ? 'Finish the open orders first' : undefined}
            style={{
              ...secondarySmallStyle,
              opacity: session.openOrderCount > 0 ? 0.45 : 1,
              cursor: session.openOrderCount > 0 ? 'not-allowed' : 'pointer',
            }}
          >
            {pending ? '…' : 'Close table'}
          </button>
        </form>
      )}
    </div>
  );
}

const primarySmallStyle: React.CSSProperties = {
  padding: '0.375rem 0.625rem',
  background: '#2563eb',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  fontSize: '0.75rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const dangerSmallStyle: React.CSSProperties = {
  padding: '0.375rem 0.625rem',
  background: '#fff',
  color: '#991b1b',
  border: '1px solid #fecaca',
  borderRadius: 6,
  fontSize: '0.75rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const secondarySmallStyle: React.CSSProperties = {
  padding: '0.375rem 0.625rem',
  background: '#fff',
  color: '#334155',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  fontSize: '0.75rem',
  fontWeight: 600,
  cursor: 'pointer',
};
