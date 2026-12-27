/**
 * Owner reports (FR-057, FR-058, FR-059).
 *
 * Guard: `report.sales` (owners hold it; a Manager preset does too). The page shows
 * the owner what the pure `lib/reports.ts` functions computed from the rows the loader
 * fetched - it never does arithmetic itself, so the numbers here and the tests agree.
 *
 * Filters are a plain GET form (date range + venue), so a report is bookmarkable and
 * works without JavaScript. The loader validates both: an unknown venue id is ignored,
 * not passed through.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { formatNaira } from '@/lib/money';
import { loadReport } from '@/lib/reports-loader';
import { Card, Panel, SectionHeader } from '@/components/ui';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Reports — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

function Stat({
  label,
  value,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
}) {
  return (
    <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: '0.25rem' }}>
      <p
        style={{
          margin: 0,
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          color: 'var(--color-text-subtle)',
        }}
      >
        {label}
      </p>
      <p
        className="tabular-nums"
        style={{
          margin: 0,
          fontFamily: 'var(--font-serif)',
          fontSize: 'var(--text-xl)',
          fontWeight: 'var(--weight-bold)',
          lineHeight: 1.1,
        }}
      >
        {value}
      </p>
      {hint !== undefined && (
        <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{hint}</p>
      )}
    </Card>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; venue?: string }>;
}) {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'report.sales')) notFound();

  const { business, actor } = context;
  const params = await searchParams;
  const report = await loadReport(business.id, {
    from: typeof params.from === 'string' ? params.from : undefined,
    to: typeof params.to === 'string' ? params.to : undefined,
    venueId: typeof params.venue === 'string' && params.venue !== '' ? params.venue : undefined,
  });

  const { totals } = report;
  const filterLabel = report.venueId === null ? 'All venues' : report.venues.find((v) => v.id === report.venueId)?.name ?? 'All venues';

  return (
    <main style={{ display: 'grid', gap: 'var(--space-5)' }}>
      <nav style={{ fontSize: 'var(--text-base)', display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
        <ConsoleBackLink actor={actor} current="/console/reports" />
      </nav>

      <SectionHeader
        title="Reports"
        description={`Sales, commission and staff activity for ${business.name} \u00b7 ${report.fromDate} to ${report.toDate} \u00b7 ${filterLabel}`}
      />

      {/* Filters: a plain GET form so the URL is the state and the report is shareable. */}
      <Card style={{ padding: 'var(--space-4)' }}>
        <form
          method="get"
          style={{
            display: 'flex',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
          }}
        >
          <label style={{ display: 'grid', gap: '0.25rem', fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)' }}>
            From
            <input
              type="date"
              name="from"
              defaultValue={report.fromDate}
              style={{
                padding: 'var(--space-2) var(--space-3)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-base)',
              }}
            />
          </label>
          <label style={{ display: 'grid', gap: '0.25rem', fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)' }}>
            To
            <input
              type="date"
              name="to"
              defaultValue={report.toDate}
              style={{
                padding: 'var(--space-2) var(--space-3)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-base)',
              }}
            />
          </label>
          <label style={{ display: 'grid', gap: '0.25rem', fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)' }}>
            Venue
            <select
              name="venue"
              defaultValue={report.venueId ?? ''}
              style={{
                padding: 'var(--space-2) var(--space-3)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-base)',
                background: 'var(--color-surface)',
              }}
            >
              <option value="">All venues</option>
              {report.venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="focus-ring"
            style={{
              padding: 'var(--space-2) var(--space-4)',
              background: 'var(--color-primary)',
              color: 'var(--color-on-primary)',
              border: 'none',
              borderRadius: 'var(--radius-md)',
              fontSize: 'var(--text-base)',
              fontWeight: 'var(--weight-semibold)',
              cursor: 'pointer',
            }}
          >
            Show report
          </button>
        </form>
      </Card>

      <section
        aria-label="Sales summary"
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))',
        }}
      >
        <Stat label="Sales" value={formatNaira(totals.salesKobo)} hint={`${totals.paidCount} paid order${totals.paidCount === 1 ? '' : 's'}`} />
        <Stat label="Average order" value={formatNaira(totals.averageOrderKobo)} hint="Paid orders only" />
        <Stat label="Commission paid" value={formatNaira(report.commissionPaidKobo)} hint="Platform commission in range" />
        <Stat label="Payouts paid" value={formatNaira(report.payouts.paidKobo)} />
        <Stat label="Payouts pending" value={formatNaira(report.payouts.pendingKobo)} />
        <Stat label="Unpaid" value={formatNaira(totals.unpaidKobo)} hint={`${totals.unpaidCount} order${totals.unpaidCount === 1 ? '' : 's'} awaiting payment`} />
      </section>

      <section aria-label="Payment breakdown" style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-bold)' }}>
          Payment breakdown
        </h2>
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-3)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
          }}
        >
          <Stat label="Online paid" value={formatNaira(totals.onlineKobo)} />
          <Stat label="Cash paid" value={formatNaira(totals.cashKobo)} />
          <Stat label="Unpaid" value={formatNaira(totals.unpaidKobo)} />
          <Stat label="Refunded" value={formatNaira(totals.refundedKobo)} hint={`${totals.refundedCount} order${totals.refundedCount === 1 ? '' : 's'}`} />
        </div>
      </section>

      <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-bold)' }}>
          By venue
        </h2>
        {report.byVenue.length === 0 ? (
          <Card style={{ padding: 'var(--space-4)' }}>
            <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-base)' }}>
              No orders in this range{report.venueId === null ? '' : ' for this venue'}.
            </p>
          </Card>
        ) : (
          <Panel title="Venue sales" meta="Totals add up to the Sales figure above">
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--color-text-muted)' }}>
                    <th style={{ padding: 'var(--space-2)' }}>Venue</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Online</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Cash</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Unpaid</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byVenue.map((row) => (
                    <tr key={row.venueId ?? 'no-venue'} style={{ borderTop: '1px solid var(--color-border)' }}>
                      <td style={{ padding: 'var(--space-2)', fontWeight: 'var(--weight-semibold)' }}>{row.venueName}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{formatNaira(row.summary.onlineKobo)}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{formatNaira(row.summary.cashKobo)}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{formatNaira(row.summary.unpaidKobo)}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right', fontWeight: 'var(--weight-semibold)' }}>{formatNaira(row.summary.salesKobo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </section>

      <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-bold)' }}>
          Top items
        </h2>
        {report.topItems.length === 0 ? (
          <Card style={{ padding: 'var(--space-4)' }}>
            <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-base)' }}>
              No paid items in this range.
            </p>
          </Card>
        ) : (
          <Panel title="Best sellers" meta="By amount, paid orders only">
            <ol style={{ margin: 0, paddingLeft: '1.25rem', display: 'grid', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
              {report.topItems.map((item) => (
                <li key={item.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
                  <span style={{ fontWeight: 'var(--weight-semibold)' }}>{item.name}</span>
                  <span className="tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
                    {item.qty} sold {'\u00b7'} {formatNaira(item.amountKobo)}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        )}
      </section>

      <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-bold)' }}>
          Staff activity
        </h2>
        {report.staff.length === 0 ? (
          <Card style={{ padding: 'var(--space-4)' }}>
            <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-base)' }}>
              No staff activity recorded in this range.
            </p>
          </Card>
        ) : (
          <Panel title="Who did what" meta="Attributed from the order event log and completed tasks">
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--color-text-muted)' }}>
                    <th style={{ padding: 'var(--space-2)' }}>Staff</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Accepted</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Rejected</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Cancelled</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Refunds</th>
                    <th style={{ padding: 'var(--space-2)', textAlign: 'right' }}>Tasks done</th>
                  </tr>
                </thead>
                <tbody>
                  {report.staff.map((row) => (
                    <tr key={row.actorId} style={{ borderTop: '1px solid var(--color-border)' }}>
                      <td style={{ padding: 'var(--space-2)', fontWeight: 'var(--weight-semibold)' }}>{row.name}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{row.accepted}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{row.rejected}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{row.cancelled}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{row.refunds}</td>
                      <td className="tabular-nums" style={{ padding: 'var(--space-2)', textAlign: 'right' }}>{row.tasksCompleted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </section>

      <RelatedLinks current="/console/reports" />
    </main>
  );
}
