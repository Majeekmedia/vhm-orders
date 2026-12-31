'use client';

/**
 * Staff order board (FR-020, FR-021, FR-037).
 *
 * ## Why it is grouped by stage, not by table
 *
 * A kitchen works through a queue; it does not look up "table 4". Grouping by stage
 * means the accepted orders are together, the ones being cooked are together, and a new
 * order is the only thing in its column â€” which is exactly the thing that needs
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
import Link from 'next/link';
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
  /** How many of this table's orders are not yet paid â€” closing needs a reason (FR-018). */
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

/**
 * What this member's board is limited to, in their own words.
 *
 * A station worker (bartender, cook) sees only tickets for their station, and a
 * venue-scoped member only their venues. Without this line the board just looks empty
 * when the kitchen has a queue and the bar does not - and "the platform is broken" is
 * the natural conclusion (client feedback, 2026-12-27).
 */
export interface BoardScopeHint {
  readonly kind: 'station' | 'venue';
  /** Station names or venue names this person's board is limited to. */
  readonly names: readonly string[];
}

export function OrderBoard({
  orders,
  sessions,
  can,
  staffing,
  scopeHint,
  newIds = new Set<string>(),
}: {
  orders: readonly BoardOrderView[];
  sessions: readonly BoardSessionView[];
  can: {
    readonly closeSession: boolean;
    /** FR-023: may this role take an order for a guest? */
    readonly takeOrder: boolean;
  };
  /** FR-044: who is on shift now, per venue. */
  staffing: readonly BoardStaffing[];
  /** Set when this board is limited to a station or a venue, so an empty board explains itself. */
  scopeHint?: BoardScopeHint | null;
  /** FR-038: order ids that arrived since the previous snapshot (visually distinct). */
  newIds?: ReadonlySet<string>;
}) {
  /*
   * Client decision 2026-12-22: every order is paid online before the kitchen sees it.
   * An unpaid order is NOT kitchen work (FR-020a). It is shown in its own list rather
   * than hidden, because an order a guest believes they placed must never be invisible
   * to staff â€” they need to see it to ask for the money.
   */
  const awaitingPayment = orders.filter((order) => order.paymentStatus !== 'paid');
  const kitchenOrders = orders.filter((order) => order.paymentStatus === 'paid');

  const byStage = new Map<string, BoardOrderView[]>();
  for (const order of kitchenOrders) {
    const list = byStage.get(order.fulfilmentStatus) ?? [];
    list.push(order);
    byStage.set(order.fulfilmentStatus, list);
  }

  /*
   * FR-044: a venue with nobody on shift still queues orders, but the board says so.
   *
   * True only when we actually KNOW the venue has nobody on shift - i.e. the staffing
   * list has an entry for that venue with an empty `onShift`. An order whose venue is not
   * in the list at all gets no warning, because "no data" is not "nobody is working".
   *
   * `staffing` is built from the venues this member can see, so for an owner it covers
   * every venue; a venue-scoped member only sees their own, which is the right scope.
   */
  const onShiftByVenue = new Map(staffing.map((entry) => [entry.venueId, entry]));
  const nobodyOnShiftFor = (order: BoardOrderView): boolean => {
    if (order.venueId === null) return false;
    const entry = onShiftByVenue.get(order.venueId);
    return entry !== undefined && entry.onShift.length === 0;
  };

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      {staffing.length > 0 && (
        <section aria-label="Who is on shift" className="vhs-section">
          <h2>On shift now</h2>
          <p className="vhs-section-sub">
            Only staff on an active shift are shown; they are the people an order can be
            assigned to.
          </p>
          <ul className="vhs-shift-list">
            {staffing.map((entry) => (
              <li
                key={entry.venueId}
                className="vhs-shift-chip"
                data-active={entry.onShift.length > 0}
              >
                <strong>{entry.venueName}:</strong>{' '}
                {entry.onShift.length > 0 ? entry.onShift.join(', ') : 'nobody on shift'}
              </li>
            ))}
          </ul>
        </section>
      )}

      {awaitingPayment.length > 0 && (
        <section className="vhs-section">
          <h2>
            Awaiting payment <span className="vhs-stage-count">{awaitingPayment.length}</span>
          </h2>
          <p className="vhs-section-sub">
            Not kitchen work yet â€” waiting for the online payment to be confirmed.
          </p>

          <div style={{ display: 'grid', gap: '0.625rem' }}>
            {awaitingPayment.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                blockedByPayment
                nobodyOnShift={nobodyOnShiftFor(order)}
                highlight={newIds.has(order.id)}
              />
            ))}
          </div>
        </section>
      )}

      {kitchenOrders.length === 0 ? (
        <div className="vhs-empty">
          <strong>No orders to prepare</strong>
          <p>
            Paid orders appear here. Orders waiting for payment show in Awaiting payment above.
          </p>
          {scopeHint != null && (
            <p>
              {scopeHint.kind === 'station'
                ? `Your board only shows tickets for ${scopeHint.names.join(', ') || 'your station'}.`
                : `Your board only shows orders for ${scopeHint.names.join(', ') || 'your venues'}.`}{' '}
              {can.takeOrder && (
                <>
                  <Link href="/console/orders/take" className="vhs-btn vhs-btn-ghost vhs-btn-sm">
                    Take an order
                  </Link>{' '}
                  or wait for the next paid order.
                </>
              )}
            </p>
          )}
          {can.takeOrder && scopeHint == null && (
            <p>
              <Link href="/console/orders/take" className="vhs-btn vhs-btn-ghost vhs-btn-sm">
                Take an order
              </Link>{' '}
              for a guest at a table.
            </p>
          )}
        </div>
      ) : (
        <div className="vhs-stages">
          {STAGES.map((stage) => {
            const stageOrders = byStage.get(stage.key) ?? [];

            return (
              <section key={stage.key} className="vhs-stage" data-has-work={stageOrders.length > 0}>
                <header className="vhs-stage-head">
                  <h2>
                    {stage.label} <span className="vhs-stage-count">{stageOrders.length}</span>
                  </h2>
                </header>
                <p className="vhs-section-sub">{stage.hint}</p>

                <div style={{ display: 'grid', gap: '0.625rem' }}>
                  {stageOrders.length === 0 && (
                    <p className="vhs-stage-empty">Nothing here.</p>
                  )}
                  {stageOrders.map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      nobodyOnShift={nobodyOnShiftFor(order)}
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
        <section className="vhs-section">
          <h2>Open tables</h2>
          <p className="vhs-section-sub">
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
  blockedByPayment = false,
  nobodyOnShift = false,
  highlight = false,
}: {
  order: BoardOrderView;
  /** True when this order is still waiting for its online payment. */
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
   * The Accept button is disabled â€” not merely warned about â€” while the order is unpaid
   * under `before_kitchen`. The server refuses it too; disabling here means the staff
   * member is not told "no" after tapping something that looked available.
   */
  const acceptsBlocked = blockedByPayment && unpaid;

  return (
    <article
      className="vhs-card"
      /* FR-038: a newly arrived ticket is visually distinct until acknowledged. */
      data-new={highlight}
    >
      <div className="vhs-card-top">
        <p className="vhs-ref">
          {order.reference}
          {highlight && <span className="vhs-badge-new">NEW</span>}
        </p>
        <span className="vhs-total">{formatNaira(order.totalKobo)}</span>
      </div>

      <p className="vhs-meta">
        {[order.servicePointLabel, order.venueName].filter(Boolean).join(' Â· ') || 'No table'}
        {order.customerName !== '' && ` Â· ${order.customerName}`}
        {order.customerPhone !== null && order.customerPhone !== '' && ` Â· ${order.customerPhone}`}
      </p>

      <ul className="vhs-items">
        {order.items.map((item) => (
          <li key={item.id}>
            <span className="vhs-qty">{item.qty}Ã—</span> {item.name}
            {item.variantName !== null && (
              <span style={{ color: 'var(--color-text-subtle)' }}> ({item.variantName})</span>
            )}
            {item.modifierNames.length > 0 && (
              <span className="vhs-modifier">+ {item.modifierNames.join(', ')}</span>
            )}
            {item.notes !== '' && <span className="vhs-item-note">â€œ{item.notes}â€</span>}
          </li>
        ))}
      </ul>

      {order.notes !== '' && (
        <p className="vhs-note">
          <strong>Order note:</strong> {order.notes}
        </p>
      )}

      {nobodyOnShift && (
        <p className="vhs-note" role="status">
          Nobody is on shift for this venue. The order is queued and will not be missed.
        </p>
      )}

      <div className="vhs-actions">
        {next !== undefined && (
          <form action={action} style={{ display: 'inline' }}>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="action" value={next.action} />
            <button
              type="submit"
              className="vhs-btn vhs-btn-primary"
              disabled={pending || acceptsBlocked}
              title={acceptsBlocked ? 'Record the payment first' : undefined}
            >
              {pending ? 'â€¦' : next.label}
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
        {order.paymentStatus !== 'paid' && (
          <span className="vhs-pay-note" data-tone="waiting">
            Waiting for online payment
          </span>
        )}

        {acceptsBlocked && (
          <span className="vhs-pay-note" data-tone="waiting">
            Payment needed before the kitchen can accept
          </span>
        )}

        {order.paymentStatus === 'paid' && (
          <span className="vhs-pay-note" data-tone="paid">
            Paid {order.paymentMethod === 'cash' ? '(cash)' : ''}
          </span>
        )}
      </div>

      {state.message !== null && (
        <p
          className="vhs-state"
          role="status"
          data-tone={state.status === 'error' ? 'error' : 'ok'}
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
    <div className="vhs-session">
      <div>
        <p className="vhs-session-title">
          {session.label} <span>Â· {session.venueName}</span>
        </p>
        <p className="vhs-session-meta">
          {session.orderCount} {session.orderCount === 1 ? 'order' : 'orders'}
          {session.orderCount > 1 && ' Â· separate bills'}
          {session.openOrderCount > 0 && ` Â· ${session.openOrderCount} still in progress`}
          {session.unpaidCount > 0 && ` Â· ${session.unpaidCount} unpaid`}
        </p>
        {state.message !== null && (
          <p className="vhs-state" role="status" data-tone={state.status === 'error' ? 'error' : 'ok'}>
            {state.message}
          </p>
        )}
      </div>

      {canClose && (
        <form action={action} className="vhs-session-form">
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
            />
          ) : null}
          <button
            type="submit"
            className="vhs-btn vhs-btn-secondary vhs-btn-sm"
            disabled={pending || session.openOrderCount > 0}
            title={session.openOrderCount > 0 ? 'Finish the open orders first' : undefined}
          >
            {pending ? 'â€¦' : 'Close table'}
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
      <button type="button" onClick={() => setOpen(true)} className="vhs-btn vhs-btn-danger">
        {label}
      </button>
    );
  }

  return (
    <form action={action} className="vhs-stop">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="action" value={actionName} />

      <label>
        Reason for {actionName === 'reject' ? 'rejecting' : 'cancelling'}
        <select name="reasonId" required defaultValue="" className="vhs-input">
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
        className="vhs-input"
      />

      {paidOnline && (
        <fieldset className="vhs-stop-row">
          <legend style={{ padding: 0 }}>Refund the guest?</legend>
          <label>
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
          <label>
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

      <div className="vhs-stop-actions">
        <button type="submit" disabled={pending} className="vhs-btn vhs-btn-danger">
          {pending ? 'â€¦' : label}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="vhs-btn vhs-btn-secondary">
          Back
        </button>
      </div>

      {state.message !== null && (
        <p className="vhs-state" role="status" data-tone={state.status === 'error' ? 'error' : 'ok'}>
          {state.message}
        </p>
      )}
    </form>
  );
}
