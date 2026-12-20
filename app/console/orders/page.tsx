/**
 * Staff orders page (FR-020 – FR-022, FR-037).
 *
 * Guard: `order.read.all` or `order.read.venue`. A kitchen or waiter holds the
 * venue-scoped one and sees this board; the ability to *act* is checked per action
 * inside the server action, because `order.prepare` and `payment.record_cash` are
 * separate permissions from reading.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { getServiceClient } from '@/lib/supabase';
import { orderScopeFor, venueFilterFor } from '@/lib/venue-scope';
import { staffOnShiftNow } from '@/lib/tasks';
import { OrderBoard, type BoardOrderView, type BoardSessionView, type BoardStaffing } from './order-board';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Orders — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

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

export default async function OrdersPage() {
  const context = await getConsoleContext();
  if (!context) notFound();

  /*
   * `order.read.all` covers the whole business; `order.read.venue` covers the venues a
   * staff member is assigned to. Both are legitimate reasons to open this page.
   */
  const canRead =
    allows(context.actor, 'order.read.all') || allows(context.actor, 'order.read.venue');
  if (!canRead) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  /*
   * The business's payment policy (FR-020b). Defaults to `before_kitchen`, matching the
   * column default — a business that has never chosen still gets the safe behaviour.
   */
  const { data: businessRow } = await supabase
    .from('businesses')
    .select('payment_timing')
    .eq('id', business.id)
    .maybeSingle<{ payment_timing: 'before_kitchen' | 'at_completion' }>();

  const paymentTiming = businessRow?.payment_timing ?? 'before_kitchen';

  /*
   * FR-042: the board is limited to the actor's assigned venues unless the role is
   * business-wide. Without this a bar-only waiter opening the board would see every
   * venue's orders (and the acceptance criterion names exactly that).
   */
  const venueFilter = venueFilterFor(orderScopeFor(actor));

  const ordersQuery = supabase
    .from('orders')
    .select(
      'id, reference, fulfilment_status, payment_status, payment_method, total_kobo, customer_name, customer_phone, notes, created_at, venue_id, service_points ( label ), venues ( name )',
    )
    .eq('business_id', business.id)
    // Only what still needs doing. Completed orders belong in a report, not on a board.
    .in('fulfilment_status', ['new', 'accepted', 'preparing', 'ready'])
    .order('created_at')
    .limit(100);

  const sessionsQuery = supabase
    .from('order_sessions')
    .select('id, opened_at, venue_id, service_points ( label ), venues ( name )')
    .eq('business_id', business.id)
    .eq('status', 'open')
    .order('opened_at');

  // `null` means business-wide (no filter); an array (possibly empty) means only those venues.
  if (venueFilter !== null) {
    ordersQuery.in('venue_id', [...venueFilter]);
    sessionsQuery.in('venue_id', [...venueFilter]);
  }

  const [{ data: orderRows }, { data: sessionRows }, { data: staffingRows }, { data: shiftRows }] = await Promise.all([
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
  ]);

  /*
   * FR-044: who is on an active shift right now, per venue. Named by the member's
   * display name, fetched once for the staff who are actually on shift.
   */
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
          'id, order_id, name_snapshot, qty, unit_price_kobo, variant_snapshot, modifiers_snapshot, station_name_snapshot, notes',
        )
        .in('order_id', orderIds)
        .returns<ItemRow[]>()
    : { data: [] as ItemRow[] };

  const itemsByOrder = new Map<string, ItemRow[]>();
  for (const row of itemRows ?? []) {
    const list = itemsByOrder.get(row.order_id) ?? [];
    list.push(row);
    itemsByOrder.set(row.order_id, list);
  }

  const orders: BoardOrderView[] = (orderRows ?? []).map((row) => ({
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

  /*
   * Order counts per session, so the board can refuse to close a table with work in
   * progress. Computed from the full set rather than with a group-by: a business has
   * tens of open orders, not thousands.
   */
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
      // FR-018: closing needs a reason while anything is unpaid.
      unpaidCount: sessionOrders.filter(
        (row) =>
          row.payment_status !== 'paid' &&
          !['rejected', 'cancelled'].includes(row.fulfilment_status),
      ).length,
    };
  });

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '72rem',
        margin: '0 auto',
        color: '#0f172a',
      }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <Link href="/console" style={{ color: '#1d4ed8' }}>
          ← Back to console
        </Link>
        <Link href="/console/venues" style={{ color: '#1d4ed8' }}>
          Venues and QR codes
        </Link>
        {/* FR-023: only offered when the role can actually take an order. */}
        {allows(actor, 'order.create.staff') && (
          <Link href="/console/orders/take" style={{ color: '#1d4ed8', fontWeight: 600 }}>
            Take an order
          </Link>
        )}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Orders</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
          Live orders for {business.name}. Refresh to see new ones.
        </p>
      </header>

      <OrderBoard
        orders={orders}
        sessions={sessions}
        paymentTiming={paymentTiming}
        staffing={staffing}
        can={{
          recordCash: allows(actor, 'payment.record_cash'),
          closeSession: allows(actor, 'session.close'),
          takeOrder: allows(actor, 'order.create.staff'),
        }}
      />
    </main>
  );
}
