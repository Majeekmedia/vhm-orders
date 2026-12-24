/**
 * Reports data loader (FR-057, FR-058, FR-059).
 *
 * Reads the raw rows for one business in a date range and one optional venue, then
 * hands them to the pure functions in `lib/reports.ts` to produce the numbers. Keeping
 * the aggregation out of this file means the query and the arithmetic can be reasoned
 * about (and tested) separately.
 *
 * ## Scope and safety
 *
 * Every query is scoped by `business_id` from the console context - never a parameter
 * from the URL. The venue filter is validated against the business's own venues, so a
 * venue id from another tenant resolves to nothing.
 */

import { getServiceClient } from './supabase';
import {
  commissionPaidKobo,
  defaultReportRange,
  groupByVenue,
  resolveReportRange,
  summariseOrders,
  summarisePayouts,
  summariseStaffActivity,
  topItems,
  type ReportEventRow,
  type ReportItemRow,
  type ReportLedgerRow,
  type ReportOrderRow,
  type ReportPayoutRow,
  type ReportTaskRow,
  type StaffActivity,
  type TopItem,
  type VenueOption,
  type VenueSales,
} from './reports';

export interface ReportData {
  readonly fromDate: string;
  readonly toDate: string;
  readonly timezone: string;
  readonly venues: readonly VenueOption[];
  /** The venue the report is filtered to, or null for all venues. */
  readonly venueId: string | null;
  readonly totals: ReturnType<typeof summariseOrders>;
  readonly byVenue: readonly VenueSales[];
  readonly topItems: readonly TopItem[];
  readonly commissionPaidKobo: number;
  readonly payouts: { readonly paidKobo: number; readonly pendingKobo: number };
  readonly staff: readonly StaffActivity[];
}

export interface ReportQuery {
  /** `YYYY-MM-DD`, inclusive. Defaults to 30 days ago in the business timezone. */
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly venueId?: string | undefined;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function loadReport(businessId: string, query: ReportQuery): Promise<ReportData> {
  const supabase = getServiceClient();

  const { data: businessRow } = await supabase
    .from('businesses')
    .select('timezone')
    .eq('id', businessId)
    .maybeSingle<{ timezone: string }>();
  const timezone = businessRow?.timezone ?? 'Africa/Lagos';

  const defaults = defaultReportRange(new Date(), timezone, 30);
  const fromDate = query.from !== undefined && DATE_RE.test(query.from) ? query.from : defaults.from;
  const toDate = query.to !== undefined && DATE_RE.test(query.to) ? query.to : defaults.to;
  const range = resolveReportRange(fromDate, toDate, timezone);

  const { data: venueRows } = await supabase
    .from('venues')
    .select('id, name')
    .eq('business_id', businessId)
    .order('sort_order')
    .returns<{ id: string; name: string }[]>();
  const venues: VenueOption[] = (venueRows ?? []).map((row) => ({ id: row.id, name: row.name }));
  const venueId =
    query.venueId !== undefined && venues.some((v) => v.id === query.venueId) ? query.venueId : null;

  // Orders in the range. The venue filter is applied in the pure `groupByVenue` below
  // for the per-venue rows, but the totals query is filtered here so the headline
  // numbers match the selected venue.
  const ordersQuery = supabase
    .from('orders')
    .select('id, venue_id, payment_status, payment_method, total_kobo, created_at')
    .eq('business_id', businessId)
    .gte('created_at', range.startUtc)
    .lt('created_at', range.endUtc)
    .order('created_at', { ascending: false })
    .limit(5000);
  if (venueId !== null) ordersQuery.eq('venue_id', venueId);

  const { data: orderRows } = await ordersQuery.returns<
    {
      id: string;
      venue_id: string | null;
      payment_status: string;
      payment_method: string | null;
      total_kobo: number;
      created_at: string;
    }[]
  >();

  const orders: ReportOrderRow[] = (orderRows ?? []).map((row) => ({
    id: row.id,
    venueId: row.venue_id,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    totalKobo: row.total_kobo,
    createdAt: row.created_at,
  }));

  const totals = summariseOrders(orders);
  const byVenue = groupByVenue(orders, venues, null);

  // Top items over the PAID orders in scope.
  const paidOrderIds = orders
    .filter((order) => order.paymentStatus === 'paid')
    .map((order) => order.id);
  let items: ReportItemRow[] = [];
  if (paidOrderIds.length > 0) {
    const { data: itemRows } = await supabase
      .from('order_items')
      .select('order_id, name_snapshot, qty, line_total_kobo')
      .in('order_id', paidOrderIds)
      .returns<{ order_id: string; name_snapshot: string; qty: number; line_total_kobo: number }[]>();
    items = (itemRows ?? []).map((row) => ({
      orderId: row.order_id,
      name: row.name_snapshot,
      qty: row.qty,
      lineTotalKobo: row.line_total_kobo,
    }));
  }

  // Commission entries and payouts in the range, scoped to this business.
  const { data: ledgerRows } = await supabase
    .from('ledger_entries')
    .select('entry_type, amount_kobo, created_at')
    .eq('business_id', businessId)
    .gte('created_at', range.startUtc)
    .lt('created_at', range.endUtc)
    .returns<{ entry_type: string; amount_kobo: number; created_at: string }[]>();
  const ledger: ReportLedgerRow[] = (ledgerRows ?? []).map((row) => ({
    entryType: row.entry_type,
    amountKobo: row.amount_kobo,
    createdAt: row.created_at,
  }));

  const { data: payoutRows } = await supabase
    .from('payouts')
    .select('amount_kobo, status, requested_at')
    .eq('business_id', businessId)
    .gte('requested_at', range.startUtc)
    .lt('requested_at', range.endUtc)
    .returns<{ amount_kobo: number; status: string; requested_at: string }[]>();
  const payouts: ReportPayoutRow[] = (payoutRows ?? []).map((row) => ({
    amountKobo: row.amount_kobo,
    status: row.status,
    requestedAt: row.requested_at,
  }));

  // Staff activity: order status events and completed tasks in the range.
  const { data: eventRows } = await supabase
    .from('order_status_events')
    .select('actor_id, to_status, reason, created_at')
    .eq('business_id', businessId)
    .gte('created_at', range.startUtc)
    .lt('created_at', range.endUtc)
    .returns<{ actor_id: string | null; to_status: string; reason: string; created_at: string }[]>();
  const events: ReportEventRow[] = (eventRows ?? []).map((row) => ({
    actorId: row.actor_id,
    toStatus: row.to_status,
    reason: row.reason,
    createdAt: row.created_at,
  }));

  const { data: taskRows } = await supabase
    .from('tasks')
    .select('completed_by, completed_at, status')
    .eq('business_id', businessId)
    .gte('completed_at', range.startUtc)
    .lt('completed_at', range.endUtc)
    .returns<{ completed_by: string | null; completed_at: string | null; status: string }[]>();
  const tasks: ReportTaskRow[] = (taskRows ?? []).map((row) => ({
    completedBy: row.completed_by,
    completedAt: row.completed_at,
    status: row.status,
  }));

  // Names for the staff who acted, from business members (fall back to short id).
  const actorIds = [...new Set([...events.map((e) => e.actorId), ...tasks.map((t) => t.completedBy)].filter((id): id is string => id !== null))];
  const nameById = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: memberRows } = await supabase
      .from('business_members')
      .select('user_id, display_name')
      .eq('business_id', businessId)
      .in('user_id', actorIds)
      .returns<{ user_id: string; display_name: string }[]>();
    for (const row of memberRows ?? []) {
      if (row.display_name.trim() !== '') nameById.set(row.user_id, row.display_name.trim());
    }
  }

  return {
    fromDate,
    toDate,
    timezone,
    venues,
    venueId,
    totals,
    byVenue,
    topItems: topItems(items, 5),
    commissionPaidKobo: commissionPaidKobo(ledger),
    payouts: summarisePayouts(payouts),
    staff: summariseStaffActivity(events, tasks, nameById),
  };
}
