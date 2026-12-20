/**
 * Table sessions: joining a bill, or opening a separate one (FR-017, FR-018).
 *
 * ## The three states a scan can be in
 *
 *   1. **No open session** → the guest orders normally; a session opens for the table.
 *   2. **Open session, no orders yet** → same as 1; the session exists but is empty.
 *   3. **Open session with a billable order** → the guest is offered a choice:
 *        *Join this table's bill* — append lines to the existing order.
 *        *Order separately* — a new order, same table, same session.
 *
 * ## Why joining needs a token
 *
 * The QR code is stuck to the table, so anyone who walks past can scan it. Without a
 * token, "join the bill" would let a passing stranger append items to a table's order, or
 * see what another party has spent. The token is issued to whoever opened the order and is
 * the proof that they were shown the bill.
 *
 * It is not a login and grants nothing else: it permits appending lines and reading that
 * one order's summary. Nothing about the business, the menu price or another table.
 *
 * ## Why "separate" is not a second session
 *
 * The partial unique index allows one open session per service point, deliberately: two
 * "current" sessions on one table would let the kitchen receive interleaved tickets it
 * cannot attribute. So separate parties share the session and get separate orders, which
 * is exactly what the requirement describes — "C's items form a separate order on the same
 * table".
 */

import { getServiceClient } from './supabase';
import { formatNaira } from './money';
import { randomBytes } from 'node:crypto';

/** A bill another guest already opened at this table. */
export interface JoinableBill {
  readonly orderId: string;
  readonly reference: string;
  readonly itemCount: number;
  readonly totalKobo: number;
  readonly totalFormatted: string;
  /** Initials only — enough for "is this my party?", never a full name to a stranger. */
  readonly openedBy: string;
}

/**
 * What does this table currently have?
 *
 * Called when the customer page loads. Returns null when there is nothing to join, which
 * is the common case: a table with no open bill.
 */
export async function findJoinableBill(
  businessId: string,
  servicePointId: string,
): Promise<JoinableBill | null> {
  const supabase = getServiceClient();

  const { data: session } = await supabase
    .from('order_sessions')
    .select('id')
    .eq('service_point_id', servicePointId)
    .eq('status', 'open')
    .maybeSingle<{ id: string }>();

  if (!session) return null;

  /*
   * The most recent order that is still open and unpaid. Older ones are not offered:
   * joining a bill that is already being settled would let a new guest add charges to a
   * payment in progress.
   */
  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, total_kobo, customer_name, created_at')
    .eq('order_session_id', session.id)
    .in('fulfilment_status', ['new', 'accepted', 'preparing'])
    .eq('payment_status', 'unpaid')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{
      id: string;
      reference: string;
      total_kobo: number;
      customer_name: string;
      created_at: string;
    }>();

  if (!order) return null;

  const { count } = await supabase
    .from('order_items')
    .select('id', { count: 'exact', head: true })
    .eq('order_id', order.id);

  return {
    orderId: order.id,
    reference: order.reference,
    itemCount: count ?? 0,
    totalKobo: order.total_kobo,
    totalFormatted: formatNaira(order.total_kobo),
    /*
     * Initials, not the name. Another party at the next table can see this screen by
     * scanning the same QR; they should be able to recognise their friend, not read a
     * stranger's full name.
     */
    openedBy: initialsOf(order.customer_name),
  };
}

function initialsOf(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .slice(0, 2);

  if (parts.length === 0) return 'Guest';
  return parts.map((part) => (part[0] ?? '').toUpperCase()).join('');
}

/** A fresh token for a new order. Same shape as a QR token: 16 bytes of hex. */
export function generateGuestToken(): string {
  return randomBytes(16).toString('hex');
}

export function isWellFormedGuestToken(token: string): boolean {
  return /^[0-9a-f]{32}$/.test(token);
}

/**
 * A fresh status token for the customer order status page (FR-063).
 *
 * The public reference is deliberately short and sequential, so possession of it alone
 * cannot authorise reading an order's status. This token is 128 bits of randomness; the
 * status URL carries it and the page authorises on the token plus the tenant.
 */
export function generateStatusToken(): string {
  return randomBytes(16).toString('hex');
}

export function isWellFormedStatusToken(token: string): boolean {
  return /^[0-9a-f]{32}$/.test(token);
}

export interface JoinableOrderSummary {
  readonly reference: string;
  readonly lines: readonly {
    readonly id: string;
    readonly name: string;
    readonly qty: number;
    readonly lineTotalKobo: number;
    readonly totalFormatted: string;
    readonly addedBy: string;
  }[];
  readonly totalKobo: number;
  readonly totalFormatted: string;
  readonly isShared: boolean;
}

/**
 * Read a bill the caller holds a token for.
 *
 * Returns null for a wrong token, a wrong business, or an order that is no longer
 * joinable — all the same answer, so a stale token cannot be used to probe which orders
 * exist.
 */
export async function readJoinedOrder(
  businessId: string,
  guestToken: string,
): Promise<JoinableOrderSummary | null> {
  if (!isWellFormedGuestToken(guestToken)) return null;

  const supabase = getServiceClient();

  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, total_kobo, is_shared_bill, business_id, fulfilment_status, payment_status')
    .eq('guest_token', guestToken)
    .eq('business_id', businessId)
    .maybeSingle<{
      id: string;
      reference: string;
      total_kobo: number;
      is_shared_bill: boolean;
      business_id: string;
      fulfilment_status: string;
      payment_status: string;
    }>();

  if (!order) return null;

  // A settled bill is closed business; showing it would imply it can still be added to.
  const joinable =
    ['new', 'accepted', 'preparing'].includes(order.fulfilment_status) &&
    order.payment_status === 'unpaid';
  if (!joinable) return null;

  const { data: items } = await supabase
    .from('order_items')
    .select('id, name_snapshot, qty, line_total_kobo, notes')
    .eq('order_id', order.id)
    .order('created_at');

  return {
    reference: order.reference,
    lines: (items ?? []).map((item) => ({
      id: item.id,
      name: item.name_snapshot,
      qty: item.qty,
      lineTotalKobo: item.line_total_kobo,
      totalFormatted: formatNaira(item.line_total_kobo),
      /*
       * Each line records who added it, which is what makes a shared bill fair. `notes`
       * carries the guest's own label; the fallback keeps the line readable when it does
       * not.
       */
      addedBy: item.notes?.startsWith('Added by ') ? item.notes.slice(9) : 'Guest',
    })),
    totalKobo: order.total_kobo,
    totalFormatted: formatNaira(order.total_kobo),
    isShared: order.is_shared_bill,
  };
}
