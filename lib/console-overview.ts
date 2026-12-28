/**
 * Owner console overview - the numbers on the dashboard, and nothing invented.
 *
 * ## The rule that shapes this module
 *
 * The brief for the redesign said: do not fabricate statistics, growth percentages or
 * business performance data. So every figure here is a COUNT or a SUM the database can
 * actually answer, and when a figure cannot be read the card is OMITTED rather than
 * shown as zero or as a plausible-looking number.
 *
 * That is why `loadConsoleOverview` returns `null` for a metric instead of 0:
 *
 *   - `salesKobo: null` means "this member may not see sales", not "sales are zero".
 *   - `totalOrders: null` means the count query failed, not "no orders ever".
 *
 * A card with no figure to show is not rendered, and no trend arrow is drawn at all:
 * there is no historical series behind this screen (today-vs-yesterday would need a
 * second range query and an interpretation the client has not agreed), so a "+12%"
 * badge would be a lie with a colour on it.
 *
 * ## Why the counts are separate queries
 *
 * Supabase returns `count` only when `head: true` and `count: 'exact'` are asked for,
 * and it cannot count two tables in one request. The four queries run in parallel, so
 * the page still costs one round trip's latency.
 *
 * ## Scope
 *
 * Every query is filtered by `business_id` taken from the console context - never from
 * the URL. The service client bypasses RLS, so that filter IS the tenant boundary,
 * exactly as in `lib/reports-loader.ts`.
 */

import { getServiceClient } from './supabase';
import { formatNaira } from './money';
import { defaultReportRange, resolveReportRange, summariseOrders, type ReportOrderRow } from './reports';
import type { Actor } from './policy';
import { allows } from './policy';

/** One headline figure for the dashboard. `value` is display-ready. */
export interface OverviewMetric {
  readonly key: 'orders' | 'venues' | 'menuItems' | 'sales';
  readonly label: string;
  readonly value: string;
}

export interface ConsoleOverview {
  /** Orders created in the last 30 days, or null when the count could not be read. */
  readonly orders30d: number | null;
  /** Total venues on the business, or null. */
  readonly venueCount: number | null;
  /** Menu items that are not archived, or null. */
  readonly menuItemCount: number | null;
  /** Paid sales in the last 30 days in kobo, or null when not readable OR not permitted. */
  readonly salesKobo: number | null;
}

/** The 30-day window used for the order and sales figures, in the business timezone. */
export function overviewRange(now: Date, timezone: string): { from: string; to: string } {
  return defaultReportRange(now, timezone, 30);
}

/**
 * Count rows in a table for one business, ignoring archived rows.
 *
 * Returns null on error so the caller can omit the card rather than print a 0 it did
 * not earn. `excludeArchived` is false for tables with no `status` column.
 */
async function countFor(
  table: 'orders' | 'venues' | 'menu_items',
  businessId: string,
  options: { readonly excludeArchived?: boolean; readonly sinceUtc?: string; readonly untilUtc?: string } = {},
): Promise<number | null> {
  const supabase = getServiceClient();
  let query = supabase.from(table).select('id', { count: 'exact', head: true }).eq('business_id', businessId);
  if (options.excludeArchived === true && table === 'menu_items') {
    query = query.neq('status', 'archived');
  }
  if (options.sinceUtc !== undefined) query = query.gte('created_at', options.sinceUtc);
  if (options.untilUtc !== undefined) query = query.lt('created_at', options.untilUtc);
  const { count, error } = await query;
  if (error !== null) {
    console.error('[console-overview] count failed', { table, code: error.code });
    return null;
  }
  return count ?? null;
}

/**
 * Paid sales in a window, summed from the same rows the Reports page reads.
 *
 * Reuses `summariseOrders` so the dashboard total and the Reports total can never
 * disagree about what counts as a sale (paid only; cash and online kept separate; a
 * refunded order is not revenue).
 */
async function salesInWindow(
  businessId: string,
  startUtc: string,
  endUtc: string,
): Promise<number | null> {
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('orders')
    .select('id, venue_id, payment_status, payment_method, total_kobo, created_at')
    .eq('business_id', businessId)
    .gte('created_at', startUtc)
    .lt('created_at', endUtc)
    .limit(5000)
    .returns<
      {
        id: string;
        venue_id: string | null;
        payment_status: string;
        payment_method: string | null;
        total_kobo: number;
        created_at: string;
      }[]
    >();

  if (error !== null) {
    console.error('[console-overview] sales query failed', { code: error.code });
    return null;
  }

  const rows: ReportOrderRow[] = (data ?? []).map((row) => ({
    id: row.id,
    venueId: row.venue_id,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    totalKobo: row.total_kobo,
    createdAt: row.created_at,
  }));

  return summariseOrders(rows).salesKobo;
}

/**
 * Load every headline figure, in parallel.
 *
 * Permissions are respected: a member without `report.sales` gets no sales figure (the
 * dashboard is only rendered for holders of that permission anyway, but the loader
 * enforces it rather than trusting its caller).
 */
export async function loadConsoleOverview(
  businessId: string,
  actor: Actor,
  now: Date = new Date(),
): Promise<ConsoleOverview | null> {
  const supabase = getServiceClient();

  const { data: businessRow } = await supabase
    .from('businesses')
    .select('timezone')
    .eq('id', businessId)
    .maybeSingle<{ timezone: string }>();
  const timezone = businessRow?.timezone ?? 'Africa/Lagos';

  const { from, to } = overviewRange(now, timezone);
  const range = resolveReportRange(from, to, timezone);
  const canSeeSales = allows(actor, 'report.sales');

  const [orders30d, venueCount, menuItemCount, salesKobo] = await Promise.all([
    countFor('orders', businessId, { sinceUtc: range.startUtc, untilUtc: range.endUtc }),
    countFor('venues', businessId),
    countFor('menu_items', businessId, { excludeArchived: true }),
    canSeeSales ? salesInWindow(businessId, range.startUtc, range.endUtc) : Promise.resolve(null),
  ]);

  return { orders30d, venueCount, menuItemCount, salesKobo };
}

/**
 * The cards to draw, in order, skipping any figure that could not be read.
 *
 * Keeping this pure means the "omit rather than fabricate" rule is testable without a
 * database: pass a partially-null overview and assert the cards that come back.
 */
export function overviewMetrics(overview: ConsoleOverview): readonly OverviewMetric[] {
  const metrics: OverviewMetric[] = [];

  if (overview.orders30d !== null) {
    metrics.push({
      key: 'orders',
      label: 'Orders \u00b7 last 30 days',
      value: overview.orders30d.toLocaleString('en-NG'),
    });
  }
  if (overview.venueCount !== null) {
    metrics.push({
      key: 'venues',
      label: 'Venues',
      value: overview.venueCount.toLocaleString('en-NG'),
    });
  }
  if (overview.menuItemCount !== null) {
    metrics.push({
      key: 'menuItems',
      label: 'Menu items',
      value: overview.menuItemCount.toLocaleString('en-NG'),
    });
  }
  if (overview.salesKobo !== null) {
    metrics.push({
      key: 'sales',
      label: 'Sales \u00b7 last 30 days',
      value: formatNaira(overview.salesKobo),
    });
  }

  return metrics;
}
