/**
 * Owner / manager reports - pure aggregation rules (FR-057, FR-058, FR-059).
 *
 * ## Why a pure module
 *
 * Every number an owner sees has to be defensible. These functions take the raw rows
 * the loader fetched and turn them into totals, sums and averages. Keeping them pure
 * means every rule is stated once and provable in milliseconds, and the loader cannot
 * quietly disagree with the page about what counts as a sale.
 *
 * ## The rules, stated plainly
 *
 *   1. **Money is integer kobo.** No float arithmetic anywhere; the average is rounded
 *      with `Math.round`, never truncated, so 3 orders of 1,000 kobo average 1,000 and
 *      not 999.
 *   2. **Paid means `payment_status = 'paid'`.** A `pending_payment` order is not a sale
 *      yet (FR-020a: the kitchen does not see it either).
 *   3. **Online, cash and unpaid are separate buckets (FR-058).** They are never combined
 *      into one "sales" number, so an owner can reconcile a till against the platform
 *      and see at a glance what is still owed.
 *   4. **Refunded orders are their own bucket.** A refunded or partially refunded order
 *      is excluded from paid sales and counted separately, so revenue is not overstated.
 *   5. **Every order is counted once.** The consolidated report is the sum of the
 *      venue rows (FR-057 acceptance: "totals equal the sum of venue sales with no
 *      double counting"). An order with no venue (`venue_id` null) gets its own
 *      "(no venue)" row so the sum still equals the total.
 *   6. **Dates are business-local.** A day starts in the business's timezone, not UTC
 *      (same rule as FR-045 checklists). The range is inclusive of both dates.
 */

export type PaymentBucket = 'online' | 'cash' | 'unpaid' | 'refunded';

/** The raw order shape the reports need. Only what is read here. */
export interface ReportOrderRow {
  readonly id: string;
  readonly venueId: string | null;
  readonly paymentStatus: string;
  readonly paymentMethod: string | null;
  readonly totalKobo: number;
  readonly createdAt: string;
}

export interface ReportItemRow {
  readonly orderId: string;
  readonly name: string;
  readonly qty: number;
  readonly lineTotalKobo: number;
}

export interface ReportLedgerRow {
  readonly entryType: string;
  readonly amountKobo: number;
  readonly createdAt: string;
}

export interface ReportPayoutRow {
  readonly amountKobo: number;
  readonly status: string;
  readonly requestedAt: string;
}

export interface ReportEventRow {
  readonly actorId: string | null;
  readonly toStatus: string;
  readonly reason: string;
  readonly createdAt: string;
}

export interface ReportTaskRow {
  readonly completedBy: string | null;
  readonly completedAt: string | null;
  readonly status: string;
}

/** Inclusive local-date range as UTC instants: [startUtc, endUtc). */
export interface ReportRange {
  readonly fromDate: string;
  readonly toDate: string;
  readonly startUtc: string;
  readonly endUtc: string;
}

export interface VenueOption {
  readonly id: string;
  readonly name: string;
}

/**
 * The UTC instant of local midnight for a `YYYY-MM-DD` date in `timezone`.
 *
 * Uses `Intl.DateTimeFormat` to learn the zone's offset at that instant rather than
 * assuming a fixed offset, so a zone with DST is still correct. One iteration is
 * enough for a report range.
 */
export function localMidnightUtc(dateStr: string, timezone: string): Date {
  const [y, m, d] = dateStr.split('-').map((part) => Number(part));
  const naive = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 0, 0, 0);
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'Africa/Lagos',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = formatter.formatToParts(new Date(naive));
    const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
    // The wall-clock reading of `naive` in the zone, expressed as if it were UTC.
    const asZone = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    const offsetMs = asZone - naive; // zone is ahead of UTC by this much
    return new Date(naive - offsetMs);
  } catch {
    // Unknown zone: fall back to UTC so the report still renders.
    return new Date(naive);
  }
}

/**
 * Resolve an inclusive `[from, to]` date range to `[startUtc, endUtc)` instants in the
 * business timezone. The end is the midnight *after* `to`, so the `to` day is included.
 */
export function resolveReportRange(fromDate: string, toDate: string, timezone: string): ReportRange {
  const start = localMidnightUtc(fromDate, timezone);
  const end = localMidnightUtc(nextDate(toDate), timezone);
  return {
    fromDate,
    toDate,
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

/** Add one calendar day to a `YYYY-MM-DD` string (UTC arithmetic on the date only). */
export function nextDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map((part) => Number(part));
  const next = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + 1));
  return next.toISOString().slice(0, 10);
}

/** Today's local date for the business timezone (default range end). */
export function localToday(now: Date, timezone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** The default report range: the last `days` days ending today, inclusive. */
export function defaultReportRange(now: Date, timezone: string, days = 30): { from: string; to: string } {
  const to = localToday(now, timezone);
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { from: start.toISOString().slice(0, 10), to };
}

/** Which bucket does an order belong to? Stated once, used by every summary. */
export function paymentBucket(order: Pick<ReportOrderRow, 'paymentStatus' | 'paymentMethod'>): PaymentBucket {
  if (order.paymentStatus === 'paid') {
    return order.paymentMethod === 'cash' ? 'cash' : 'online';
  }
  if (order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded') {
    return 'refunded';
  }
  // unpaid, pending_payment - and anything unknown - count as not yet paid.
  return 'unpaid';
}

export interface OrderSummary {
  readonly onlineKobo: number;
  readonly cashKobo: number;
  readonly unpaidKobo: number;
  readonly refundedKobo: number;
  /** Paid order count (online + cash). */
  readonly paidCount: number;
  readonly unpaidCount: number;
  readonly refundedCount: number;
  /** Average paid order value in kobo, rounded; 0 when there are no paid orders. */
  readonly averageOrderKobo: number;
  /** Total collected = online + cash (excludes refunded and unpaid). */
  readonly salesKobo: number;
}

/** Summarise one set of orders into the three payment buckets + AOV (FR-057, FR-058). */
export function summariseOrders(orders: readonly ReportOrderRow[]): OrderSummary {
  let onlineKobo = 0;
  let cashKobo = 0;
  let unpaidKobo = 0;
  let refundedKobo = 0;
  let paidCount = 0;
  let unpaidCount = 0;
  let refundedCount = 0;

  for (const order of orders) {
    const bucket = paymentBucket(order);
    if (bucket === 'online') {
      onlineKobo += order.totalKobo;
      paidCount += 1;
    } else if (bucket === 'cash') {
      cashKobo += order.totalKobo;
      paidCount += 1;
    } else if (bucket === 'refunded') {
      refundedKobo += order.totalKobo;
      refundedCount += 1;
    } else {
      unpaidKobo += order.totalKobo;
      unpaidCount += 1;
    }
  }

  const salesKobo = onlineKobo + cashKobo;
  return {
    onlineKobo,
    cashKobo,
    unpaidKobo,
    refundedKobo,
    paidCount,
    unpaidCount,
    refundedCount,
    averageOrderKobo: paidCount > 0 ? Math.round(salesKobo / paidCount) : 0,
    salesKobo,
  };
}

export interface VenueSales {
  readonly venueId: string | null;
  readonly venueName: string;
  readonly summary: OrderSummary;
}

/**
 * Group orders by venue. An order with no venue is its own group so the sum of the
 * groups always equals the consolidated total (FR-057 acceptance).
 */
export function groupByVenue(
  orders: readonly ReportOrderRow[],
  venues: readonly VenueOption[],
  onlyVenueId: string | null,
): VenueSales[] {
  const nameById = new Map(venues.map((v) => [v.id, v.name]));
  const byVenue = new Map<string | null, ReportOrderRow[]>();

  for (const order of orders) {
    if (onlyVenueId !== null && order.venueId !== onlyVenueId) continue;
    const list = byVenue.get(order.venueId) ?? [];
    list.push(order);
    byVenue.set(order.venueId, list);
  }

  const rows: VenueSales[] = [];
  for (const [venueId, list] of byVenue) {
    rows.push({
      venueId,
      venueName: venueId === null ? '(no venue)' : nameById.get(venueId) ?? 'Unknown venue',
      summary: summariseOrders(list),
    });
  }
  // Known venues alphabetical, "(no venue)" last.
  rows.sort((a, b) => {
    if (a.venueId === null) return 1;
    if (b.venueId === null) return -1;
    return a.venueName.localeCompare(b.venueName);
  });
  return rows;
}

export interface TopItem {
  readonly name: string;
  readonly qty: number;
  readonly amountKobo: number;
}

/**
 * Top-selling items by amount, over the PAID orders only.
 *
 * Callers pass the items of the paid orders they want included (a filtered venue, a
 * date range). Ties break by quantity then name so the order is deterministic.
 */
export function topItems(items: readonly ReportItemRow[], limit = 5): TopItem[] {
  const byName = new Map<string, { qty: number; amountKobo: number }>();
  for (const item of items) {
    const existing = byName.get(item.name) ?? { qty: 0, amountKobo: 0 };
    existing.qty += item.qty;
    existing.amountKobo += item.lineTotalKobo;
    byName.set(item.name, existing);
  }
  return [...byName.entries()]
    .map(([name, v]) => ({ name, qty: v.qty, amountKobo: v.amountKobo }))
    .sort((a, b) => b.amountKobo - a.amountKobo || b.qty - a.qty || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Commission paid to the platform in the range (entries are debits, so negate). */
export function commissionPaidKobo(ledger: readonly ReportLedgerRow[]): number {
  let total = 0;
  for (const entry of ledger) {
    if (entry.entryType === 'commission') total += Math.abs(entry.amountKobo);
  }
  return total;
}

export interface PayoutSummary {
  readonly paidKobo: number;
  readonly pendingKobo: number;
}

/** Payouts paid and payouts still in flight (requested/approved/processing). */
export function summarisePayouts(payouts: readonly ReportPayoutRow[]): PayoutSummary {
  let paidKobo = 0;
  let pendingKobo = 0;
  for (const payout of payouts) {
    if (payout.status === 'paid') paidKobo += payout.amountKobo;
    else if (payout.status === 'requested' || payout.status === 'approved' || payout.status === 'processing') {
      pendingKobo += payout.amountKobo;
    }
  }
  return { paidKobo, pendingKobo };
}

export interface StaffActivity {
  readonly actorId: string;
  readonly name: string;
  readonly accepted: number;
  readonly cancelled: number;
  readonly rejected: number;
  readonly refunds: number;
  readonly tasksCompleted: number;
}

/**
 * Per-staff activity (FR-059): orders accepted, cancellations, rejections, refunds
 * decided and tasks completed.
 *
 * Attribution comes from the event's `actor_id` (never guessed). A refund is a
 * cancellation event whose reason records `refund=refund` - that is the only place the
 * decision is recorded against a person today (see gap-audit FR-024).
 */
export function summariseStaffActivity(
  events: readonly ReportEventRow[],
  tasks: readonly ReportTaskRow[],
  names: ReadonlyMap<string, string>,
): StaffActivity[] {
  const byActor = new Map<string, { accepted: number; cancelled: number; rejected: number; refunds: number; tasksCompleted: number }>();

  const get = (actorId: string) => {
    const existing = byActor.get(actorId);
    if (existing) return existing;
    const fresh = { accepted: 0, cancelled: 0, rejected: 0, refunds: 0, tasksCompleted: 0 };
    byActor.set(actorId, fresh);
    return fresh;
  };

  for (const event of events) {
    if (event.actorId === null) continue;
    const row = get(event.actorId);
    if (event.toStatus === 'accepted') row.accepted += 1;
    if (event.toStatus === 'cancelled') {
      row.cancelled += 1;
      if (event.reason.includes('refund=refund')) row.refunds += 1;
    }
    if (event.toStatus === 'rejected') row.rejected += 1;
  }

  for (const task of tasks) {
    if (task.status !== 'done' || task.completedBy === null) continue;
    get(task.completedBy).tasksCompleted += 1;
  }

  return [...byActor.entries()]
    .map(([actorId, counts]) => ({
      actorId,
      name: names.get(actorId) ?? actorId.slice(0, 8),
      ...counts,
    }))
    .sort(
      (a, b) =>
        b.accepted + b.cancelled + b.rejected + b.tasksCompleted -
        (a.accepted + a.cancelled + a.rejected + a.tasksCompleted) || a.name.localeCompare(b.name),
    );
}
