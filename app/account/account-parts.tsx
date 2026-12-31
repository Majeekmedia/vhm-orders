/**
 * Shared presentational parts for the customer account pages.
 *
 * The dashboard (`app/account/page.tsx`) and the order detail page both need the same
 * vocabulary - a section title, label+value stat cards, definition detail items, a
 * totals breakdown. One definition here means a restyle changes both at once.
 *
 * Server components only (no hooks): these are structure, not interaction.
 */

import type { ReactNode } from 'react';

/**
 * A section heading inside an account page.
 *
 * The page-level H1 lives in `AccountShell`'s green band, so section titles are H2s -
 * two H1s on one page is a heading-order error.
 */
export function SectionTitle({
  children,
  count,
  actions,
}: {
  readonly children: ReactNode;
  /** Optional count shown after the title in the quieter numeral style. */
  readonly count?: number | undefined;
  readonly actions?: ReactNode | undefined;
}) {
  return (
    <div className="vhu-section-title">
      <h2>
        {children}
        {count !== undefined && <span className="vhu-count">{count}</span>}
      </h2>
      {actions !== undefined && <div className="vhu-section-actions">{actions}</div>}
    </div>
  );
}

/**
 * One label + value card in the dashboard's summary row.
 *
 * `hint` is an optional supporting sentence under the value (the order detail page
 * uses it for the status explanation); without it the card is the compact KPI shape.
 */
export function StatCard({
  label,
  value,
  hint,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly hint?: ReactNode | undefined;
}) {
  return (
    <div className="vhu-stat">
      <p className="vhu-stat-label">{label}</p>
      <div className="vhu-stat-value">{value}</div>
      {hint !== undefined && <p className="vhu-stat-hint">{hint}</p>}
    </div>
  );
}

/** A labelled value in a definition list (name, phone, status rows). */
export function DetailItem({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="vhu-detail">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A label on the left, money on the right - one line of a totals breakdown. */
export function AmountRow({
  label,
  children,
  emphasis = false,
}: {
  readonly label: string;
  readonly children: ReactNode;
  /** Draws the divider and bold weight for the final total. */
  readonly emphasis?: boolean;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: '0.75rem',
        fontSize: emphasis ? '0.9375rem' : '0.8125rem',
        fontWeight: emphasis ? 700 : 400,
        borderTop: emphasis ? '1px solid var(--vhu-border)' : 'none',
        paddingTop: emphasis ? '0.5rem' : 0,
      }}
    >
      <dt style={{ color: emphasis ? 'var(--vhu-text)' : 'var(--vhu-text-muted)' }}>{label}</dt>
      <dd className="tabular-nums" style={{ margin: 0 }}>
        {children}
      </dd>
    </div>
  );
}

/** A status badge: word + colour, never colour alone. */
export function StatusBadge({
  tone,
  children,
}: {
  readonly tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  readonly children: ReactNode;
}) {
  return (
    <span className="vhu-badge" data-tone={tone}>
      {children}
    </span>
  );
}
