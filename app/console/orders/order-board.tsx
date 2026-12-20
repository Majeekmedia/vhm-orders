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

import { useActionState, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { REJECT_CANCEL_REASONS, type RefundDecision } from '@/lib/orders';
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
  /** The guest's phone, when they gave one (FR-022). Null means not supplied. */
  readonly customerPhone: string | null;
  readonly servicePointLabel: string | null;
  readonly venueName: string | null;
  /** FR-044: which venue the order is for, to check who is on shift. */
  readonly venueId: string | null;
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
  /** How many of this table's orders are not yet paid — closing needs a reason (FR-018). */
  readonly unpaidCount: number;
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

export interface BoardStaffing {
  readonly venueId: string;
  readonly venueName: string;
  /** Names of staff on an active shift for this venue right now (FR-044). */
  readonly onShift: readonly string[];
}

export function OrderBoard({
  orders,
  sessions,
  paymentTiming,
  can,
  staffing,
  newIds = new Set<string>(),
}: {
  orders: readonly BoardOrderView[];
  sessions: readonly BoardSessionView[];
  /** FR-020b: when this business takes payment. */
  paymentTiming: 'before_kitchen' | 'at_completion';
  can: {
    readonly recordCash: boolean;
    readonly closeSession: boolean;
    /** FR-023: may this role take an order for a guest? */
    readonly takeOrder: boolean;
  };
  /** FR-044: who is on shift now, per venue. */
  staffing: readonly BoardStaffing[];
  /** FR-038: order ids that arrived since the previous snapshot (visually distinct). */
  newIds?: ReadonlySet<string>;
}) {
  /*
   * Under `before_kitchen` an unpaid order is not kitchen work (FR-020a). It is shown in
   * its own list rather than hidden, because an order a guest believes they placed must
   * never be invisible to staff — they need to see it to ask for the money.
   *
   * Under `at_completion` the order is ordinary kitchen work and is paid before the table
   * closes.
   */
  const awaitingPayment =
    paymentTiming === 'before_kitchen'
      ? orders.filter((order) => order.paymentStatus !== 'paid')
      : [];

  const kitchenOrders =
    paymentTiming === 'before_kitchen'
      ? orders.filter((order) => order.paymentStatus === 'paid')
      : orders;

  const byStage = new Map<string, BoardOrderView[]>();
  for (const order of kitchenOrders) {
    const list = byStage.get(order.fulfilmentStatus) ?? [];
    list.push(order);
    byStage.set(order.fulfilmentStatus, list);
  }

  /* FR-044: a venue with nobody on shift still queues orders, but the board says so. */
  const onShiftByVenue = new Map(staffing.map((entry) => [entry.venueId, entry]));
  const staffingFor = (venueId: string | null): BoardStaffing | null =>
    venueId === null ? null : onShiftByVenue.get(venueId) ?? null;

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      {staffing.length > 0 && (
        <section aria-label="Who is on shift">
          <h2 style={{ margin: '0 0 0.25rem', fontSize: '0.9375rem' }}>On shift now</h2>
          <p style={{ margin: '0 0 0.375rem', fontSize: '0.75rem', color: '#94a3b8' }}>
            Only staff on an active shift are shown; they are the people an order can be
            assigned to.
          </p>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {staffing.map((entry) => (
              <li
                key={entry.venueId}
                style={{
                  padding: '0.375rem 0.625rem',
                  borderRadius: 8,
                  border: `1px solid ${entry.onShift.length > 0 ? '#bbf7d0' : '#fde68a'}`,
                  background: entry.onShift.length > 0 ? '#f0fdf4' : '#fffbeb',
                  fontSize: '0.8125rem',
                }}
              >
                <strong>{entry.venueName}:</strong>{' '}
                {entry.onShift.length > 0 ? entry.onShift.join(', ') : 'nobody on shift'}
              </li>
            ))}
          </ul>
        </section>
      )}
      {awaitingPayment.length > 0 && (
        <section>
          <h2 style={{ margin: '0 0 0.125rem', fontSize: '0.9375rem' }}>
            Awaiting payment{' '}
            <span style={{ color: '#b45309', fontWeight: 400 }}>({awaitingPayment.length})</span>
          </h2>
          <p style={{ margin: '0 0 0.625rem', fontSize: '0.75rem', color: '#94a3b8' }}>
            Not kitchen work yet. Record the payment and the order moves to <strong>New</strong>.
          </p>

          <div style={{ display: 'grid', gap: '0.625rem' }}>
            {awaitingPayment.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                canRecordCash={can.recordCash}
                blockedByPayment
                highlight={newIds.has(order.id)}
              />
            ))}
          </div>
        </section>
      )}

      {kitchenOrders.length === 0 ? (
        <div
          style={{
            padding: '2.5rem 1.5rem',
            textAlign: 'center',
            border: '1px dashed #cbd5e1',
            borderRadius: 10,
            background: '#fff',
          }}
        >
          <p style={{ margin: '0 0 0.375rem', fontSize: '1rem', fontWeight: 600 }}>No orders to prepare</p>
          <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
            {paymentTiming === 'before_kitchen'
              ? 'Paid orders appear here. Unpaid orders wait in Awaiting payment above.'
              : 'When a guest orders from a table QR code, it appears here straight away.'}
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
                    <OrderCard
                      key={order.id}
                      order={order}
                      canRecordCash={can.recordCash}
                      highlight={newIds.has(order.id)}
                    />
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

function OrderCard({
  order,
  canRecordCash,
  blockedByPayment = false,
  nobodyOnShift = false,
  highlight = false,
}: {
  order: BoardOrderView;
  canRecordCash: boolean;
  /** True when this business takes payment before the kitchen (FR-020a). */
  blockedByPayment?: boolean;
  /** FR-044: true when the order's venue has nobody on shift. */
  nobodyOnShift?: boolean;
  /** FR-038: true when this order arrived since the previous snapshot. */
  highlight?: boolean;
}) {
  const [state, action, pending] = useActionState(advanceOrderAction, initialBoardState);
  const next = NEXT_ACTION[order.fulfilmentStatus];
  const unpaid = order.paymentStatus !== 'paid';

  /*
   * The Accept button is disabled — not merely warned about — while the order is unpaid
   * under `before_kitchen`. The server refuses it too; disabling here means the staff
   * member is not told "no" after tapping something that looked available.
   */
  const acceptsBlocked = blockedByPayment && unpaid;

  return (
    <article
      style={{
        border: highlight ? '2px solid #f59e0b' : '1px solid #e2e8f0',
        borderRadius: 10,
        background: highlight ? '#fffbeb' : '#fff',
        padding: '0.875rem',
        /* FR-038: a newly arrived ticket is visually distinct until acknowledged. */
        boxShadow: highlight ? '0 0 0 2px rgba(245,158,11,0.25)' : undefined,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
        <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 700, fontFamily: 'ui-monospace, monospace' }}>
          {order.reference}
          {highlight && (
            <span
              style={{
                marginLeft: '0.5rem',
                padding: '0.0625rem 0.375rem',
                borderRadius: 4,
                fontSize: '0.625rem',
                fontWeight: 700,
                background: '#f59e0b',
                color: '#ffffff',
                verticalAlign: 'middle',
              }}
            >
              NEW
            </span>
          )}
        </p>
        <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{formatNaira(order.totalKobo)}</span>
      </div>

      <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
        {[order.servicePointLabel, order.venueName].filter(Boolean).join(' · ') || 'No table'}
        {order.customerName !== '' && ` · ${order.customerName}`}
        {order.customerPhone !== null && order.customerPhone !== '' && ` · ${order.customerPhone}`}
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

      {nobodyOnShift && (
        <p
          role="status"
          style={{
            margin: '0.5rem 0 0',
            padding: '0.375rem 0.5rem',
            background: '#fef9c3',
            border: '1px solid #fde68a',
            borderRadius: 5,
            fontSize: '0.75rem',
            color: '#854d0e',
          }}
        >
          Nobody is on shift for this venue. The order is queued and will not be missed.
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.375rem', marginTop: '0.625rem', flexWrap: 'wrap' }}>
        {next !== undefined && (
          <form action={action} style={{ display: 'inline' }}>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="action" value={next.action} />
            <button
              type="submit"
              disabled={pending || acceptsBlocked}
              title={acceptsBlocked ? 'Record the payment first' : undefined}
              style={{
                ...primarySmallStyle,
                opacity: acceptsBlocked ? 0.45 : 1,
                cursor: acceptsBlocked ? 'not-allowed' : 'pointer',
              }}
            >
              {pending ? '…' : next.label}
            </button>
          </form>
        )}

        {order.fulfilmentStatus === 'new' && (
          <StopOrderForm
            orderId={order.id}
            actionName="reject"
            label="Reject"
            paidOnline={order.paymentStatus === 'paid' && order.paymentMethod === 'online'}
          />
        )}

        {/* FR-024: once a kitchen has accepted an order, stopping it is a cancellation,
            which also carries a reason. */}
        {(order.fulfilmentStatus === 'accepted' || order.fulfilmentStatus === 'preparing') && (
          <StopOrderForm
            orderId={order.id}
            actionName="cancel"
            label="Cancel order"
            paidOnline={order.paymentStatus === 'paid' && order.paymentMethod === 'online'}
          />
        )}

        {/* Cash is recorded separately from fulfilment: a cash order is served before it
            is paid, so tying the two together would be wrong. */}
        {order.paymentStatus !== 'paid' && canRecordCash && (
          <form action={action} style={{ display: 'inline' }}>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="action" value="record_cash" />
            <button type="submit" disabled={pending} style={secondarySmallStyle}>
              Record cash paid
            </button>
          </form>
        )}

        {acceptsBlocked && (
          <span style={{ fontSize: '0.6875rem', color: '#b45309', alignSelf: 'center', fontWeight: 600 }}>
            Payment needed before the kitchen can accept
          </span>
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
          {session.orderCount > 1 && ' · separate bills'}
          {session.openOrderCount > 0 && ` · ${session.openOrderCount} still in progress`}
          {session.unpaidCount > 0 && ` · ${session.unpaidCount} unpaid`}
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
        <form action={action} style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="hidden" name="sessionId" value={session.id} />
          {/*
            FR-018: when anything is unpaid, closing requires a reason. The field appears
            only in that case, so a settled table closes in one tap.
          */}
          {session.openOrderCount > 0 || session.unpaidCount > 0 ? (
            <input
              name="closureReason"
              placeholder="Why close with unpaid orders?"
              aria-label="Reason for closing with unpaid orders"
              style={{
                padding: '0.25rem 0.4375rem',
                border: '1px solid #fde68a',
                background: '#fffbeb',
                borderRadius: 5,
                fontSize: '0.75rem',
                fontFamily: 'inherit',
                width: '13rem',
              }}
            />
          ) : null}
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

/**
 * Reject or cancel an order with a required reason (FR-024).
 *
 * A two-step control rather than a bare button: the first click opens the reason form,
 * so nobody rejects an order by a stray tap on a busy shift. The reason list is the
 * configured one shared with the server action; a paid online order additionally asks for
 * a refund decision, because a cancellation that leaves the money undecided is exactly
 * what the requirement exists to prevent.
 */
function StopOrderForm({
  orderId,
  actionName,
  label,
  paidOnline,
}: {
  orderId: string;
  actionName: 'reject' | 'cancel';
  label: string;
  paidOnline: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(advanceOrderAction, initialBoardState);
  const [refund, setRefund] = useState<RefundDecision | ''>('');

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={dangerSmallStyle}>
        {label}
      </button>
    );
  }

  return (
    <form
      action={action}
      style={{
        display: 'grid',
        gap: '0.375rem',
        padding: '0.5rem',
        border: '1px solid #fecaca',
        background: '#fef2f2',
        borderRadius: 6,
        flexBasis: '100%',
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="action" value={actionName} />

      <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#991b1b' }}>
        Reason for {actionName === 'reject' ? 'rejecting' : 'cancelling'}
        <select name="reasonId" required defaultValue="" style={stopSelectStyle}>
          <option value="" disabled>
            Choose a reason
          </option>
          {REJECT_CANCEL_REASONS.map((reason) => (
            <option key={reason.id} value={reason.id}>
              {reason.label}
            </option>
          ))}
        </select>
      </label>

      <input
        name="reasonText"
        placeholder="Optional details"
        aria-label="Optional details for the reason"
        maxLength={500}
        style={stopInputStyle}
      />

      {paidOnline && (
        <fieldset
          style={{
            border: 'none',
            padding: 0,
            margin: 0,
            display: 'flex',
            gap: '0.75rem',
            alignItems: 'center',
            fontSize: '0.6875rem',
            color: '#991b1b',
            fontWeight: 600,
          }}
        >
          <legend style={{ padding: 0 }}>Refund the guest?</legend>
          <label style={{ display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
            <input
              type="radio"
              name="refundDecision"
              value="refund"
              checked={refund === 'refund'}
              onChange={() => setRefund('refund')}
              required
            />
            Refund
          </label>
          <label style={{ display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
            <input
              type="radio"
              name="refundDecision"
              value="no_refund"
              checked={refund === 'no_refund'}
              onChange={() => setRefund('no_refund')}
            />
            No refund
          </label>
        </fieldset>
      )}

      <div style={{ display: 'flex', gap: '0.375rem' }}>
        <button type="submit" disabled={pending} style={dangerSmallStyle}>
          {pending ? '…' : label}
        </button>
        <button type="button" onClick={() => setOpen(false)} style={secondarySmallStyle}>
          Back
        </button>
      </div>

      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.75rem',
            color: state.status === 'error' ? '#991b1b' : '#166534',
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

const stopSelectStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  marginTop: '0.1875rem',
  padding: '0.3125rem 0.4375rem',
  border: '1px solid #fca5a5',
  borderRadius: 5,
  fontSize: '0.75rem',
  fontWeight: 400,
  fontFamily: 'inherit',
  color: '#0f172a',
  background: '#fff',
};

const stopInputStyle: React.CSSProperties = {
  padding: '0.3125rem 0.4375rem',
  border: '1px solid #fca5a5',
  borderRadius: 5,
  fontSize: '0.75rem',
  fontFamily: 'inherit',
  color: '#0f172a',
  background: '#fff',
};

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
