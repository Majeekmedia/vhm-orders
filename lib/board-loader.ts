/**
 * Staff board loader (FR-020, FR-038, FR-040, FR-042, FR-044).
 *
 * One function builds the board's data, shared by the server-rendered page (first
 * paint) and the JSON polling endpoint (FR-038). Keeping it in one place means the
 * initial render and a poll return exactly the same shape, so the client can replace
 * state wholesale without a merge bug.
 *
 * Guard: the caller must pass a console context whose actor can read orders.
 */

import type { ConsoleContext } from './console-context';
import { getServiceClient } from './supabase';
import { allows } from './policy';
import { orderScopeFor, venueFilterFor, stationFilterFor } from './venue-scope';
import { staffOnShiftNow } from './tasks';
import type { BoardOrderView, BoardSessionView, BoardStaffing } from '@/app/console/orders/order-board';

export interface BoardStation {
  readonly id: string;
  readonly name: string;
}

export interface BoardData {
  readonly orders: readonly BoardOrderView[];
  readonly sessions: readonly BoardSessionView[];
  readonly staffing: readonly BoardStaffing[];
  /** FR-039: stations a staff member may pin phone alerts to. */
  readonly stations: readonly BoardStation[];
}

interface OrderRow {
  id: string;
  reference: string;
  fulfilment_status: string;
  payment_status: string;
  payment_method: string | null;
  total_kobo: number;
  customer_name: string;
  customer_phone: string | null;
  notes: string;
  created_at: string;
  venue_id: string | null;
  service_points: { label: string } | null;
  venues: { name: string } | null;
}

interface ItemRow {
  id: string;
  order_id: string;
  name_snapshot: string;
  qty: number;
  unit_price_kobo: number;
  variant_snapshot: { name?: string } | null;
  modifiers_snapshot: { name?: string }[] | null;
  /** Client decision 2026-12-24: the station this line is prepared by. */
  station_id: string | null;
  station_name_snapshot: string;
  notes: string;
}

interface SessionRow {
  id: string;
  opened_at: string;
  venue_id: string;
  service_points: { label: string } | null;
  venues: { name: string } | null;
}

export async function loadBoard(context: ConsoleContext): Promise<BoardData | null> {
  const { business, actor } = context;
  const canRead =
    allows(actor, 'order.read.all') ||
    allows(actor, 'order.read.venue') ||
    allows(actor, 'order.read.station');
  if (!canRead) return null;

  const supabase = getServiceClient();

  // FR-042: limit to the actor's venues unless the role is business-wide.
  const scope = orderScopeFor(actor);
  const venueFilter = venueFilterFor(scope);
  /*
   * Client decision 2026-12-24: a station worker (bartender, cook) sees only the orders
   * that carry a ticket for one of their stations. `null` means "no station filter".
   */
  const stationFilter = stationFilterFor(scope);

  const ordersQuery = supabase
    .from('orders')
    .select(
      'id, reference, fulfilment_status, payment_status, payment_method, total_kobo, customer_name, customer_phone, notes, created_at, venue_id, service_points ( label ), venues ( name )',
    )
    .eq('business_id', business.id)
    .in('fulfilment_status', ['new', 'accepted', 'preparing', 'ready'])
    /*
     * Newest 100, then reversed below so the board still reads oldest-first (FIFO is how
     * a kitchen works a queue). Ordering ascending in the query would cut the NEWEST
     * orders off at the limit — a busy venue would stop seeing new tickets (FR-038).
     */
    .order('created_at', { ascending: false })
    .limit(100);

  const sessionsQuery = supabase
    .from('order_sessions')
    .select('id, opened_at, venue_id, service_points ( label ), venues ( name )')
    .eq('business_id', business.id)
    .eq('status', 'open')
    .order('opened_at');

  if (venueFilter !== null) {
    ordersQuery.in('venue_id', [...venueFilter]);
    sessionsQuery.in('venue_id', [...venueFilter]);
  }

  const [{ data: orderRows }, { data: sessionRows }, { data: staffingRows }, { data: shiftRows }, { data: stationRows }] =
    await Promise.all([
      ordersQuery.returns<OrderRow[]>(),
      sessionsQuery.returns<SessionRow[]>(),
      supabase
        .from('venues')
        .select('id, name')
        .eq('business_id', business.id)
        .order('sort_order')
        .returns<{ id: string; name: string }[]>(),
      supabase
        .from('shifts')
        .select('venue_id, staff_id, starts_at, ends_at')
        .eq('business_id', business.id)
        .returns<{ venue_id: string; staff_id: string; starts_at: string; ends_at: string }[]>(),
      supabase
        .from('stations')
        .select('id, name')
        .eq('business_id', business.id)
        .eq('is_active', true)
        .order('sort_order')
        .returns<{ id: string; name: string }[]>(),
    ]);

  // FR-044: who is on an active shift right now, per venue.
  const onShiftIds = new Set((shiftRows ?? []).map((row) => row.staff_id));
  const nameById = new Map<string, string>();
  if (onShiftIds.size > 0) {
    const { data: memberRows } = await supabase
      .from('business_members')
      .select('user_id, display_name')
      .eq('business_id', business.id)
      .in('user_id', [...onShiftIds]);
    for (const row of memberRows ?? []) {
      if (row.user_id) nameById.set(row.user_id, row.display_name || row.user_id.slice(0, 8));
    }
  }
  const now = new Date();
  const staffing: BoardStaffing[] = (staffingRows ?? []).map((venue) => {
    const forVenue = (shiftRows ?? [])
      .filter((shift) => shift.venue_id === venue.id)
      .map((shift) => ({ staffId: shift.staff_id, startsAt: shift.starts_at, endsAt: shift.ends_at }));
    return {
      venueId: venue.id,
      venueName: venue.name,
      onShift: staffOnShiftNow(forVenue, now).map((id) => nameById.get(id) ?? id.slice(0, 8)),
    };
  });

  const orderIds = (orderRows ?? []).map((row) => row.id);
  const { data: itemRows } = orderIds.length
    ? await supabase
        .from('order_items')
        .select(
          'id, order_id, name_snapshot, qty, unit_price_kobo, variant_snapshot, modifiers_snapshot, station_id, station_name_snapshot, notes',
        )
        .in('order_id', orderIds)
        .returns<ItemRow[]>()
    : { data: [] as ItemRow[] };

  /*
   * Station scope (client decision 2026-12-24): when the actor is a station worker, keep
   * only the orders that have at least one line for one of their stations. An empty
   * station set means they see nothing - fail closed, not "all".
   */
  const visibleOrderIds =
    stationFilter === null
      ? null
      : new Set(
          (itemRows ?? [])
            .filter((item) => item.station_id !== null && stationFilter.includes(item.station_id))
            .map((item) => item.order_id),
        );

  const visibleOrderRows =
    visibleOrderIds === null
      ? (orderRows ?? [])
      : (orderRows ?? []).filter((row) => visibleOrderIds.has(row.id));

  const itemsByOrder = new Map<string, ItemRow[]>();
  for (const row of itemRows ?? []) {
    const list = itemsByOrder.get(row.order_id) ?? [];
    list.push(row);
    itemsByOrder.set(row.order_id, list);
  }

  /*
   * The query fetched the newest 100 (`.order('created_at', { ascending: false })`).
   * Reverse here so the board still presents them oldest-first, the order a kitchen
   * actually works through a queue.
   */
  const orders: BoardOrderView[] = [...visibleOrderRows].reverse().map((row) => ({
    id: row.id,
    reference: row.reference,
    fulfilmentStatus: row.fulfilment_status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    totalKobo: row.total_kobo,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    servicePointLabel: row.service_points?.label ?? null,
    venueName: row.venues?.name ?? null,
    venueId: row.venue_id,
    notes: row.notes,
    createdAt: row.created_at,
    items: (itemsByOrder.get(row.id) ?? []).map((item) => ({
      id: item.id,
      name: item.name_snapshot,
      qty: item.qty,
      unitPriceKobo: item.unit_price_kobo,
      variantName: item.variant_snapshot?.name ?? null,
      modifierNames: (item.modifiers_snapshot ?? [])
        .map((modifier) => modifier.name)
        .filter((name): name is string => typeof name === 'string'),
      stationName: item.station_name_snapshot,
      notes: item.notes,
    })),
  }));

  const sessionIdsByPoint = new Map<string, string>();
  for (const session of sessionRows ?? []) {
    sessionIdsByPoint.set(session.id, session.id);
  }

  const sessions: BoardSessionView[] = (sessionRows ?? []).map((session) => {
    const sessionOrders = (orderRows ?? []).filter(
      (row) => sessionIdsByPoint.has(session.id) && row.fulfilment_status !== 'completed',
    );
    return {
      id: session.id,
      label: session.service_points?.label ?? 'Table',
      venueName: session.venues?.name ?? '',
      openedAt: session.opened_at,
      orderCount: sessionOrders.length,
      openOrderCount: sessionOrders.filter((row) =>
        ['new', 'accepted', 'preparing', 'ready'].includes(row.fulfilment_status),
      ).length,
      unpaidCount: sessionOrders.filter(
        (row) =>
          row.payment_status !== 'paid' &&
          !['rejected', 'cancelled'].includes(row.fulfilment_status),
      ).length,
    };
  });

  return { orders, sessions, staffing, stations: (stationRows ?? []).map((row) => ({ id: row.id, name: row.name })) };
}
