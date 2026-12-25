/**
 * Shared presentational parts for the customer account pages.
 *
 * The dashboard (app/account/page.tsx) established a look: serif section headings
 * (`SectionTitle`), a row of label+value stat cards (`StatCard`), labelled detail
 * items and `Panel` sections with a tinted header strip. The order detail page had
 * its own hand-rolled copies of the same things, which is why it read as a different
 * screen. Everything below is that vocabulary in one place, used by every account
 * page, so a change is made once.
 *
 * Server components only (no hooks): these are structure, not interaction.
 */

import type { ReactNode } from 'react';
import { Card } from '@/components/ui';

/**
 * A section heading inside an account page.
 *
 * The page-level H1 lives in `AccountShell`'s navy band, so section titles are H2s -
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
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 'var(--space-3)',
        flexWrap: 'wrap',
      }}
    >
      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-serif)',
          fontSize: 'var(--text-lg)',
          fontWeight: 'var(--weight-bold)',
          color: 'var(--color-text)',
        }}
      >
        {children}
        {count !== undefined && (
          <span
            style={{
              marginLeft: 'var(--space-2)',
              fontFamily: 'inherit',
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--weight-normal)',
              color: 'var(--color-text-subtle)',
            }}
          >
            {count}
          </span>
        )}
      </h2>
      {actions !== undefined && (
        <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center' }}>{actions}</div>
      )}
    </div>
  );
}

/** The small uppercase label that sits above a value in stat cards and detail rows. */
export const accountLabelStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-xs)',
  fontWeight: 'var(--weight-semibold)',
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  color: 'var(--color-text-subtle)',
};

/**
 * One label + value card, as used in the dashboard's summary row.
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
    <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: '0.25rem', alignContent: 'start' }}>
      <p style={accountLabelStyle}>{label}</p>
      <div
        className="tabular-nums"
        style={{
          margin: 0,
          fontFamily: 'var(--font-serif)',
          fontSize: 'var(--text-xl)',
          fontWeight: 'var(--weight-bold)',
          lineHeight: 1.1,
          color: 'var(--color-text)',
        }}
      >
        {value}
      </div>
      {hint !== undefined && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>{hint}</p>
      )}
    </Card>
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
    <div style={{ display: 'grid', gap: '0.125rem', minWidth: 0 }}>
      <dt style={accountLabelStyle}>{label}</dt>
      <dd
        style={{
          margin: 0,
          fontSize: 'var(--text-md)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--color-text)',
          /*
           * A long unbroken value (an email address, a reference) must wrap inside its
           * column. Without this it overflows the grid cell and paints behind the
           * neighbouring card on a narrow screen - found on /account/details at 360px.
           */
          minWidth: 0,
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
        }}
      >
        {children}
      </dd>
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
        gap: 'var(--space-3)',
        fontSize: emphasis ? 'var(--text-md)' : 'var(--text-sm)',
        fontWeight: emphasis ? 'var(--weight-bold)' : 'var(--weight-normal)',
        borderTop: emphasis ? '1px solid var(--color-border)' : 'none',
        paddingTop: emphasis ? 'var(--space-2)' : 0,
      }}
    >
      <dt style={{ color: emphasis ? 'var(--color-text)' : 'var(--color-text-muted)' }}>{label}</dt>
      <dd className="tabular-nums" style={{ margin: 0 }}>
        {children}
      </dd>
    </div>
  );
}

/** The row layout shared by order lists (dashboard recent orders, orders history). */
export function orderRowStyle(): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 'var(--space-4)',
    flexWrap: 'wrap',
    padding: 'var(--space-4)',
  };
}

/** The secondary "ghost" action button used beside a primary link on account pages. */
export const accountGhostLink: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '0.5625rem 1rem',
  borderRadius: 8,
  border: '1px solid var(--color-border-strong)',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  fontSize: 'var(--text-sm)',
  fontWeight: 600,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};
