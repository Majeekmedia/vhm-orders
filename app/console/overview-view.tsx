/**
 * The owner console dashboard's presentational pieces.
 *
 * ## Why the pieces are split out of page.tsx
 *
 * `page.tsx` owns the guards and the data; this file owns the drawing. That division is
 * what makes the "no fabricated numbers" rule reviewable: everything here takes a value
 * that was already computed, and the only thing it can do with a missing value is skip
 * the card.
 *
 * ## Server components only
 *
 * No `'use client'` here. The only interactive thing on the dashboard is a link, and a
 * link is a link. Keeping it server-rendered means the dashboard costs no client
 * JavaScript beyond the bell that already existed.
 */

import Link from 'next/link';
import type { OverviewMetric } from '@/lib/console-overview';
import { ConsoleIcon, type ConsoleIconName } from './console-icons';

/** The soft-background hue a card's icon sits on. Decoration only - never meaning. */
type Tone = 'green' | 'blue' | 'amber' | 'violet' | 'teal' | 'rose' | 'slate';

const METRIC_ICON: Record<OverviewMetric['key'], { icon: ConsoleIconName; tone: Tone }> = {
  orders: { icon: 'orders', tone: 'green' },
  venues: { icon: 'venues', tone: 'blue' },
  menuItems: { icon: 'menu', tone: 'amber' },
  sales: { icon: 'sales', tone: 'violet' },
};

/**
 * The greeting, the context line, and the date chip.
 *
 * "Welcome back, <name>" uses the account email's local part only when there is nothing
 * better - the honest fallback is "Welcome back" with no name at all, which is what a
 * member with no display name should see rather than an email address read aloud in a
 * room full of staff.
 */
export function ConsoleWelcome({
  firstName,
  businessName,
  isOwner,
  statusCopy,
  dateLabel,
  daysLabel,
}: {
  readonly firstName: string | null;
  readonly businessName: string;
  readonly isOwner: boolean;
  readonly statusCopy: string;
  readonly dateLabel: string;
  readonly daysLabel: string;
}) {
  return (
    <div className="vhc-welcome">
      <div style={{ minWidth: 0 }}>
        {/*
         * The heading is the greeting ONLY. A sentence about the business inside the
         * <h1> made a screen reader announce one long run-on heading, and it is not
         * what the page is called. The context sits in a real <p> below it.
         */}
        <h1>{firstName === null ? 'Welcome back' : `Welcome back, ${firstName}`}</h1>
        <p className="vhc-welcome-lead">
          Here&apos;s what&apos;s happening at {businessName}.
        </p>
        <p className="vhc-welcome-meta">
          {isOwner ? 'Owner console' : 'Manager console'}
          {' · '}
          {statusCopy}
        </p>
      </div>

      {/*
       * The date chip is a real control in the reference (it opens a date picker). Here
       * it is a LINK to the Reports screen with the same 30-day window, which is the
       * only place this application has a date filter. A button that opens nothing would
       * be worse than no control.
       */}
      <Link
        href="/console/reports"
        className="vhc-date focus-ring"
        style={{ textDecoration: 'none' }}
      >
        <ConsoleIcon name="calendar" size={16} />
        <span>{dateLabel}</span>
        <span style={{ color: 'var(--color-text-subtle)', fontWeight: 500 }}>· {daysLabel}</span>
      </Link>
    </div>
  );
}

/**
 * The four statistics cards.
 *
 * Renders nothing at all when there is no figure to show - not a row of zeros. A zero
 * is a claim ("you have sold nothing") and this screen has no right to make it when the
 * count could not be read.
 */
export function ConsoleStats({ metrics }: { readonly metrics: readonly OverviewMetric[] }) {
  if (metrics.length === 0) return null;

  return (
    <section aria-label="Business overview" className="vhc-stats">
      {metrics.map((metric) => {
        const { icon, tone } = METRIC_ICON[metric.key];
        return (
          <div className="vhc-stat" key={metric.key}>
            <span className={`vhc-stat-icon vhc-tone-${tone}`}>
              <ConsoleIcon name={icon} size={20} />
            </span>
            <div className="vhc-stat-body">
              <p className="vhc-stat-value tabular-nums">{metric.value}</p>
              <p className="vhc-stat-label">{metric.label}</p>
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** A single navigation card: icon, title, one-line description, chevron. */
export interface OverviewCard {
  readonly href: string;
  readonly title: string;
  readonly description: string;
  readonly icon: ConsoleIconName;
  readonly tone: Tone;
}

/**
 * The "Where to go" grid.
 *
 * The whole card is the link (a real `<a>` wrapping the icon, text and chevron), so the
 * tap target is the full card on a phone - which is the difference between a 44px row
 * and a 20px one. The chevron is `aria-hidden` because it says nothing the link text
 * does not already say.
 */
export function ConsoleDestinationGrid({
  cards,
  heading = 'Where to go',
  hint,
}: {
  readonly cards: readonly OverviewCard[];
  readonly heading?: string;
  readonly hint?: string;
}) {
  if (cards.length === 0) return null;

  return (
    <section style={{ marginBottom: '1.75rem' }}>
      <div className="vhc-section-head">
        <h2>{heading}</h2>
        {hint !== undefined && <p>{hint}</p>}
      </div>
      <div className="vhc-cards">
        {cards.map((card) => (
          <Link key={card.href} href={card.href} className="vhc-card focus-ring">
            <span className={`vhc-card-icon vhc-tone-${card.tone}`}>
              <ConsoleIcon name={card.icon} size={20} />
            </span>
            <span className="vhc-card-body">
              <span className="vhc-card-title">{card.title}</span>
              <span className="vhc-card-desc">{card.description}</span>
            </span>
            <ConsoleIcon name="chevron" size={18} className="vhc-card-chevron" />
          </Link>
        ))}
      </div>
    </section>
  );
}

/**
 * A written empty state.
 *
 * Used where a dashboard section has nothing to list: no venues yet, no menu items yet.
 * It names the next action instead of showing a blank rectangle, which is the rule
 * design.md states for every list in this console.
 */
export function ConsoleEmpty({
  icon,
  title,
  children,
  action,
}: {
  readonly icon: ConsoleIconName;
  readonly title: string;
  readonly children: React.ReactNode;
  readonly action?: React.ReactNode;
}) {
  return (
    <div className="vhc-empty">
      <span className="vhc-stat-icon vhc-tone-slate" style={{ width: '2.5rem', height: '2.5rem' }}>
        <ConsoleIcon name={icon} size={20} />
      </span>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
      {action}
    </div>
  );
}
