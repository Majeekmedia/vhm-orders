/**
 * Staff order board actions (FR-020, FR-021, FR-022).
 *
 * Every transition is checked against `FULFILMENT_TRANSITIONS` before it is written, and
 * the transition is recorded in `order_status_events`. Nothing here trusts a status
 * supplied by the client: the client says *what it wants to do* ("accept"), and the
 * server decides whether that is legal from the current state.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { orderScopeFor, canSeeOrderInScope } from '@/lib/venue-scope';
import {
  notifyCustomerOrderReady,
  notifyStaffOfAcceptedOrder,
  schedulePush,
} from '@/lib/push-sender';
import { pushTriggerForStatus } from '@/lib/push';
import {
  canTransitionFulfilment,
  isRejectCancelReason,
  isRefundDecision,
  rejectCancelReasonLabel,
  type FulfilmentStatus,
} from '@/lib/orders';
import type { Permission } from '@/lib/permissions';

export interface BoardActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
}

/** The action a staff member is taking, mapped to the status it produces. */
const ACTION_TARGET: Record<string, { status: FulfilmentStatus; permission: Permission }> = {
  accept: { status: 'accepted', permission: 'order.accept' },
  reject: { status: 'rejected', permission: 'order.reject' },
  prepare: { status: 'preparing', permission: 'order.prepare' },
  ready: { status: 'ready', permission: 'order.ready' },
  serve: { status: 'served', permission: 'order.serve' },
  complete: { status: 'completed', permission: 'order.serve' },
  cancel: { status: 'cancelled', permission: 'order.cancel' },
  record_cash: { status: 'served', permission: 'payment.record_cash' },
};

export async function advanceOrderAction(
  _previous: BoardActionState,
  formData: FormData,
): Promise<BoardActionState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.' };

  const orderId = String(formData.get('orderId') ?? '');
  const action = String(formData.get('action') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return { status: 'error', message: 'Unknown order.' };
  }

  const target = ACTION_TARGET[action];
  if (!target) return { status: 'error', message: 'Unknown action.' };

  if (!allows(context.actor, target.permission)) {
    return {
      status: 'error',
      message: `Your role does not include permission to do that (${target.permission}).`,
    };
  }

  const supabase = getServiceClient();

  // Scoped to this business: an order id from another tenant matches nothing.
  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, fulfilment_status, payment_status, payment_method, venue_id')
    .eq('id', orderId)
    .eq('business_id', context.business.id)
    .maybeSingle<{
      id: string;
      reference: string;
      fulfilment_status: FulfilmentStatus;
      payment_status: string;
      payment_method: string | null;
      venue_id: string | null;
    }>();

  if (!order) return { status: 'error', message: 'That order does not exist.' };

  /*
   * FR-042: a venue-scoped role may only act on orders for its assigned venues even by
   * URL. The board list already filters, but the action is a public endpoint and the
   * page filter alone would not stop a crafted id — this is the enforcement.
   */
  if (!canSeeOrderInScope(orderScopeFor(context.actor), order.venue_id)) {
    // Deliberately the same message as a missing order so another venue's existence
    // is not confirmed.
    return { status: 'error', message: 'That order does not exist.' };
  }

  /*
   * Recording cash is a payment action, not a fulfilment one. It is handled separately
   * because a cash order is typically served before it is paid, so moving the
   * fulfilment track here would be wrong.
   */
  if (action === 'record_cash') {
    if (order.payment_status === 'paid') {
      return { status: 'ok', message: `${order.reference} was already marked paid.` };
    }

    const { error } = await supabase
      .from('orders')
      .update({ payment_status: 'paid', payment_method: 'cash' })
      .eq('id', order.id)
      .eq('business_id', context.business.id);

    if (error) {
      console.error('[board] cash record failed', { code: error.code });
      return { status: 'error', message: 'Could not record the payment. Please try again.' };
    }

    await supabase.from('order_status_events').insert({
      order_id: order.id,
      business_id: context.business.id,
      track: 'payment',
      from_status: order.payment_status,
      to_status: 'paid',
      actor_id: context.actor.userId,
      reason: 'cash recorded by staff',
    });

    revalidatePath('/console/orders');
    return { status: 'ok', message: `${order.reference}: cash recorded.` };
  }

  // Refuse an illegal transition rather than writing a state the UI cannot render.
  if (!canTransitionFulfilment(order.fulfilment_status, target.status)) {
    return {
      status: 'error',
      message: `Cannot move ${order.reference} from ${order.fulfilment_status} to ${target.status}.`,
    };
  }

  /*
   * FR-024: a rejection or cancellation must carry a reason from the configured list,
   * plus optional free text. The reason id is stored on the order (filterable); the
   * free text goes on the status event (audit note).
   *
   * A paid ONLINE order additionally requires a refund decision. A cash order is exempt
   * because it was never charged — but a paid online order with a blank refund decision
   * is exactly the "money nobody decided about" gap the requirement names.
   */
  const isStopStatus = target.status === 'rejected' || target.status === 'cancelled';
  let reasonId: string | null = null;
  let reasonText = '';
  let refundDecision: string | null = null;

  if (isStopStatus) {
    const rawReason = String(formData.get('reasonId') ?? '').trim();
    reasonText = String(formData.get('reasonText') ?? '').trim();

    if (!isRejectCancelReason(rawReason)) {
      return {
        status: 'error',
        message: 'Choose a reason for rejecting or cancelling this order.',
      };
    }
    reasonId = rawReason;

    if (reasonText.length > 500) {
      return { status: 'error', message: 'The reason note is too long.' };
    }

    const paidOnline =
      order.payment_status === 'paid' && order.payment_method === 'online';

    if (paidOnline) {
      const rawRefund = String(formData.get('refundDecision') ?? '').trim();
      if (!isRefundDecision(rawRefund)) {
        return {
          status: 'error',
          message:
            'This order was paid online. Choose whether the guest is refunded before cancelling.',
        };
      }
      refundDecision = rawRefund;
    }
  }

  /*
   * FR-020a/FR-020b: the kitchen only accepts paid orders when the business takes payment
   * before the kitchen.
   *
   * A database trigger enforces this too, so a future writer cannot bypass it. Checking
   * here as well is not redundancy for its own sake: it turns a raised exception into a
   * sentence a staff member can act on — "record the payment first" — instead of a
   * constraint violation they would report as a bug.
   */
  if (target.status === 'accepted' && order.payment_status !== 'paid') {
    const { data: businessRow } = await supabase
      .from('businesses')
      .select('payment_timing')
      .eq('id', context.business.id)
      .maybeSingle<{ payment_timing: 'before_kitchen' | 'at_completion' }>();

    if ((businessRow?.payment_timing ?? 'before_kitchen') === 'before_kitchen') {
      return {
        status: 'error',
        message: `${order.reference} has not been paid. Record the payment first — this business takes payment before the kitchen starts.`,
      };
    }
  }

  /* The order update, carrying the FR-024 reason and refund decision when stopping. */
  const orderUpdate: Record<string, unknown> = { fulfilment_status: target.status };
  if (isStopStatus) {
    orderUpdate['cancellation_reason'] = reasonId;
    if (refundDecision !== null) orderUpdate['refund_decision'] = refundDecision;
  }

  const { error } = await supabase
    .from('orders')
    .update(orderUpdate)
    .eq('id', order.id)
    .eq('business_id', context.business.id);

  if (error) {
    console.error('[board] transition failed', { code: error.code });
    return { status: 'error', message: 'Could not update the order. Please try again.' };
  }

  /*
   * The audit note: the action, the chosen reason label, the free text and — for a
   * paid online cancellation — the refund decision. That is what someone reading the
   * history afterwards needs, in one sentence they do not have to reconstruct.
   */
  const eventReason = isStopStatus
    ? [
        action,
        rejectCancelReasonLabel(reasonId ?? ''),
        reasonText,
        refundDecision !== null ? `refund=${refundDecision}` : '',
      ]
        .filter((part) => part !== '')
        .join(' - ')
    : action;

  const { error: eventError } = await supabase.from('order_status_events').insert({
    order_id: order.id,
    business_id: context.business.id,
    track: 'fulfilment',
    from_status: order.fulfilment_status,
    to_status: target.status,
    actor_id: context.actor.userId,
    reason: eventReason,
  });
  if (eventError) {
    console.error('[board] status event failed', { code: eventError.code });
  }

  /*
   * Station tickets follow the order. A ticket left `queued` after the order has been
   * served would keep appearing on a board, so the ticket state is brought along.
   * Best-effort: the order status is the authority and is already written.
   */
  const ticketStatus =
    target.status === 'preparing'
      ? 'preparing'
      : target.status === 'ready'
        ? 'ready'
        : target.status === 'served' || target.status === 'completed'
          ? 'served'
          : target.status === 'cancelled' || target.status === 'rejected'
            ? 'cancelled'
            : 'accepted';

  const ticketUpdate: Record<string, unknown> = { status: ticketStatus };
  if (ticketStatus === 'accepted') {
    ticketUpdate['accepted_by'] = context.actor.userId;
    ticketUpdate['accepted_at'] = new Date().toISOString();
  }
  if (ticketStatus === 'ready') ticketUpdate['ready_at'] = new Date().toISOString();
  if (ticketStatus === 'served') ticketUpdate['served_at'] = new Date().toISOString();

  const { error: ticketError } = await supabase
    .from('order_tickets')
    .update(ticketUpdate)
    .eq('order_id', order.id)
    .eq('business_id', context.business.id);

  if (ticketError) {
    console.error('[board] ticket update failed', { code: ticketError.code });
  }

  /*
   * FR-039 / FR-064: notify after the response is sent, never before.
   *
   * - A newly **accepted** order notifies devices subscribed to the station(s) its
   *   tickets route to (`notifyStaffOfAcceptedOrder`).
   * - A newly **ready** order notifies the guest's subscribed browser
   *   (`notifyCustomerOrderReady`) — "order ready" is the only customer event (FR-064).
   * Both are best-effort: the board and the status page stay authoritative, and a
   * missing VAPID key or a dead subscription must never fail this action. `schedulePush`
   * runs the work after the action returns and swallows any error.
   */
  const pushTrigger = pushTriggerForStatus(target.status);
  if (pushTrigger === 'staff') {
    schedulePush(() => notifyStaffOfAcceptedOrder(order.id, context.business.id));
  } else if (pushTrigger === 'customer') {
    schedulePush(() => notifyCustomerOrderReady(order.id, context.business.id));
  }

  revalidatePath('/console/orders');
  return { status: 'ok', message: `${order.reference} → ${target.status}.` };
}

/**
 * Close an order session (FR-018).
 *
 * Closing is what frees the table for the next party: the partial unique index allows
 * only one open session per point, so this is the button that lets a new guest start.
 */
export async function closeSessionAction(
  _previous: BoardActionState,
  formData: FormData,
): Promise<BoardActionState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.' };

  if (!allows(context.actor, 'session.close')) {
    return { status: 'error', message: 'Your role does not include permission to close a session.' };
  }

  const sessionId = String(formData.get('sessionId') ?? '');
  const overrideReason = String(formData.get('closureReason') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return { status: 'error', message: 'Unknown session.' };
  }

  const supabase = getServiceClient();

  const { data: session } = await supabase
    .from('order_sessions')
    .select('id, status, service_point_id, venue_id')
    .eq('id', sessionId)
    .eq('business_id', context.business.id)
    .maybeSingle<{ id: string; status: string; service_point_id: string; venue_id: string }>();

  if (!session) return { status: 'error', message: 'That session does not exist.' };

  // FR-042: a venue-scoped role may only close sessions in its assigned venues.
  if (!canSeeOrderInScope(orderScopeFor(context.actor), session.venue_id)) {
    return { status: 'error', message: 'That session does not exist.' };
  }
  if (session.status !== 'open') {
    return { status: 'ok', message: 'That session is already closed.' };
  }

  // Refuse while orders are still open: closing the table would hide unfinished work.
  const { count: openOrders } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('order_session_id', session.id)
    .in('fulfilment_status', ['new', 'accepted', 'preparing', 'ready']);

  if ((openOrders ?? 0) > 0) {
    return {
      status: 'error',
      message: `${openOrders} order(s) on this table are still in progress. Finish or cancel them first.`,
    };
  }

  /*
   * FR-018: a table closes when the bill is settled, **or** with an explicit reason.
   *
   * The database trigger refuses an unpaid close with no reason, so the manager must say
   * why. That is the difference between a mistake and a decision — and it is who-and-why
   * in the audit trail afterwards.
   */
  const { count: unpaidOrders } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('order_session_id', session.id)
    .neq('payment_status', 'paid')
    .not('fulfilment_status', 'in', '("rejected","cancelled")');

  const closureReason =
    (unpaidOrders ?? 0) > 0
      ? overrideReason === ''
        ? null
        : 'unpaid_staff_override'
      : 'settled';

  if (closureReason === null) {
    return {
      status: 'error',
      message: `This table has ${unpaidOrders} unpaid order(s). Settle them, or close anyway with a reason — that records who did it.`,
    };
  }

  const { error } = await supabase
    .from('order_sessions')
    .update({
      status: 'closed',
      closed_at: new Date().toISOString(),
      closure_reason: closureReason,
      closed_by: context.actor.userId,
    })
    .eq('id', session.id)
    .eq('business_id', context.business.id);

  if (error) {
    console.error('[board] session close failed', { code: error.code });
    return { status: 'error', message: 'Could not close the session. Please try again.' };
  }

  revalidatePath('/console/orders');
  return {
    status: 'ok',
    message:
      closureReason === 'unpaid_staff_override'
        ? 'Table closed with unpaid orders — recorded against your name.'
        : 'Table closed. It can be opened again for the next guest.',
  };
}
