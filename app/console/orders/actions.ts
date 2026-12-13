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
import { canTransitionFulfilment, type FulfilmentStatus } from '@/lib/orders';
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
    .select('id, reference, fulfilment_status, payment_status, payment_method')
    .eq('id', orderId)
    .eq('business_id', context.business.id)
    .maybeSingle<{
      id: string;
      reference: string;
      fulfilment_status: FulfilmentStatus;
      payment_status: string;
      payment_method: string | null;
    }>();

  if (!order) return { status: 'error', message: 'That order does not exist.' };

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

  const { error } = await supabase
    .from('orders')
    .update({ fulfilment_status: target.status })
    .eq('id', order.id)
    .eq('business_id', context.business.id);

  if (error) {
    console.error('[board] transition failed', { code: error.code });
    return { status: 'error', message: 'Could not update the order. Please try again.' };
  }

  const { error: eventError } = await supabase.from('order_status_events').insert({
    order_id: order.id,
    business_id: context.business.id,
    track: 'fulfilment',
    from_status: order.fulfilment_status,
    to_status: target.status,
    actor_id: context.actor.userId,
    reason: action,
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
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return { status: 'error', message: 'Unknown session.' };
  }

  const supabase = getServiceClient();

  const { data: session } = await supabase
    .from('order_sessions')
    .select('id, status, service_point_id')
    .eq('id', sessionId)
    .eq('business_id', context.business.id)
    .maybeSingle<{ id: string; status: string; service_point_id: string }>();

  if (!session) return { status: 'error', message: 'That session does not exist.' };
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

  const { error } = await supabase
    .from('order_sessions')
    .update({ status: 'closed', closed_at: new Date().toISOString() })
    .eq('id', session.id)
    .eq('business_id', context.business.id);

  if (error) {
    console.error('[board] session close failed', { code: error.code });
    return { status: 'error', message: 'Could not close the session. Please try again.' };
  }

  revalidatePath('/console/orders');
  return { status: 'ok', message: 'Table closed. It can be opened again for the next guest.' };
}
