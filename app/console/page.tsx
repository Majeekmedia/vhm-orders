/**
 * Owner / manager console - overview.
 *
 * Every page under /console follows the same guard order, and the order matters:
 *
 *   1. Session. No user -> 404 (not a redirect; see the note below).
 *   2. Membership. The business comes from the user's membership row, never the
 *      URL. A user with no membership has nowhere to go.
 *   3. Permission. allows(actor, permission) - the same policy layer everything
 *      else uses, so the console cannot drift from the API's rules.
 *
 * Why 404 rather than redirecting to /login: an unauthenticated visitor should not
 * learn that /console exists. The login form is reachable by knowing the URL.
 *
 * DESIGN (M5.5)
 *
 * The frame (header, max width, padding) comes from app/console/layout.tsx, so this page
 * only describes its content. Every colour, gap and type size is a token from
 * globals.css, so there is no hex code here to drift from another screen.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { getSignedInUser } from '@/lib/auth';
import { canOpenConsolePage } from '@/lib/console-links';
import { allows } from '@/lib/policy';
import { loadConsoleOverview, overviewMetrics } from '@/lib/console-overview';
import { consolePageMeta } from '@/lib/console-map';
import {
  ConsoleDestinationGrid,
  ConsoleStats,
  ConsoleWelcome,
  type OverviewCard,
} from './overview-view';
import { Card, SectionHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Console - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

const STATUS_COPY: Record<string, string> = {
  active: 'Live - customers can order',
  pending: 'Not live yet - finish setup before sharing the link',
  suspended: 'Suspended - customers cannot order',
};

/** The greeting name: the first word of the account email, or nothing. */
function greetingName(email: string | null | undefined): string | null {
  if (typeof email !== 'string') return null;
  const local = email.split('@')[0] ?? '';
  const first = local.split(/[._-]/)[0] ?? '';
  if (first === '') return null;
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

/** The hue a destination card's icon takes, cycled in display order. */
const CARD_TONES = ['green', 'blue', 'amber', 'violet', 'teal', 'rose', 'slate'] as const;

/**
 * The card title for each module.
 *
 * Deliberately shorter than `CONSOLE_PAGE_LABELS` in a few places - a card has room for
 * "Venues and QR codes", but the phone tab bar and the sidebar do not - and phrased the
 * way the owner thinks about the screen rather than the way the route is named.
 */
const CARD_TITLE: Readonly<Record<string, string>> = {
  '/console/orders': 'Orders',
  '/console/venues': 'Venues and QR codes',
  '/console/menu': 'Menu',
  '/console/variants': 'Variants',
  '/console/venue-menu': 'Venue availability',
  '/console/stock': 'Stock',
  '/console/extras': 'Add-ons',
  '/console/addons': 'Add-on groups',
  '/console/staff': 'Staff',
  '/console/shifts': 'Shifts',
  '/console/checklists': 'Checklists',
  '/console/tasks': 'Tasks',
  '/console/roles': 'Roles and permissions',
  '/console/stations': 'Stations',
  '/console/branding': 'Branding',
  '/console/reports': 'Reports',
  '/console/wallet': 'Wallet',
  '/console/security': 'Security',
};

/** The date shown in the welcome chip: today, in the browser-independent ISO form. */
function dateLabelFor(now: Date): string {
  return now.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default async function ConsoleOverviewPage() {
  const context = await getConsoleContext();

  if (!context) {
    /*
     * Two different people reach this branch, and they deserve different pages.
     *
     *   - Not signed in          -> 404. An anonymous visitor must not learn that
     *                               /console exists.
     *   - Signed in, no business -> a real explanation. A staff member who was just
     *                               invited, or whose membership was deactivated, needs
     *                               to know that rather than see a 404 that looks like
     *                               the platform is broken.
     */
    const user = await getSignedInUser();
    if (!user) notFound();

    return (
      <div style={{ maxWidth: 'var(--console-narrow)' }}>
        <SectionHeader title="No business linked to this account" />
        <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
          <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            You are signed in as <strong>{user.email ?? 'unknown'}</strong>, but this account
            is not attached to a business yet.
          </p>
          <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            If you were invited to a business, ask its owner to check that your invitation
            has been accepted. If you believe this is a mistake, contact Village Headmaster.
          </p>
        </Card>
      </div>
    );
  }

  const { actor, business, memberships } = context;
  /*
   * The greeting falls back to the account email's first word and then to no name at
   * all - never to an invented display name, and never to a full email address read
   * aloud in a room full of staff.
   */
  const memberEmail = context.email ?? null;

  /*
   * Overview is for people who can see the whole business (report.sales / owners).
   * A waiter, cook, cashier or front-desk is a SHIFT worker: their work is the orders
   * board, not a dashboard of destinations. Sending them to the board instead of a 404
   * is the difference between "you can start work" and "this platform is broken" -
   * every staff invitee landed on the 404 before this.
   */
  const canSeeOverview = allows(actor, 'report.sales');
  const canWorkOrders =
    allows(actor, 'order.read.all') ||
    allows(actor, 'order.read.venue') ||
    allows(actor, 'order.read.station');

  /*
   * A member whose role grants no console page at all.
   *
   * Switching a staff member to a freshly-made role (for example a new "Bartender"
   * role created with a few permissions copied from a template) can leave them with
   * nothing openable. Before 2026-12-27 `/console` simply called notFound(), so after
   * the switch the member was locked out of the whole console — which is exactly what
   * looked like "changing the role did not work".
   *
   * A real explanation names the role and the fix (the owner adds a permission), so
   * nobody is left staring at a 404 that looks like the platform is broken.
   */
  if (!canSeeOverview) {
    if (canWorkOrders) redirect('/console/orders');
    if (allows(actor, 'task.complete') || allows(actor, 'task.assign')) redirect('/console/tasks');

    return (
      <div style={{ maxWidth: 'var(--console-narrow)' }}>
        <SectionHeader title="Your role has no console pages yet" />
        <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
          <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            You are signed in to <strong>{business.name}</strong>, but your role has no
            permissions that open any page here yet.
          </p>
          <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            Ask the owner to open{' '}
            {canOpenConsolePage(actor, '/console/roles') ? (
              <Link href="/console/roles" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                Roles and permissions
              </Link>
            ) : (
              <strong>Roles and permissions</strong>
            )}{' '}
            and add what this role needs — for example “See orders for their venues” for a
            waiter, or “See orders for their station” for a bar or kitchen role.
          </p>
        </Card>
      </div>
    );
  }

  const canEditMenu = allows(actor, 'menu.edit');
  const canAdjustStock = allows(actor, 'stock.adjust');
  const canManageStaff = allows(actor, 'staff.manage');
  const canManageRoles = allows(actor, 'role.manage');
  const canManageStations = allows(actor, 'station.manage');
  const canViewWallet = allows(actor, 'wallet.view');
  const canManageVenues = allows(actor, 'venue.manage');
  const canSeeOrders =
    allows(actor, 'order.read.all') || allows(actor, 'order.read.venue');

  /*
   * Real figures only. `loadConsoleOverview` returns null for anything it could not read
   * (or is not allowed to read), and `overviewMetrics` then omits that card - so this
   * dashboard can never show a zero it did not earn or an invented growth percentage.
   *
   * The sales figure needs `report.sales`, which this page already requires to render,
   * so the guard inside the loader is belt-and-braces rather than a second decision.
   */
  const overview = await loadConsoleOverview(business.id, actor);
  const metrics = overview === null ? [] : overviewMetrics(overview);

  /*
   * The destination list, in order of how often a restaurant needs it. Every screen the
   * member may open is listed: the same `canOpenConsolePage` map the pages enforce, so
   * the dashboard can neither offer a 404 nor hide a screen that works.
   */
  const destinationHrefs: string[] = [];

  if (canSeeOrders) destinationHrefs.push('/console/orders');
  if (canManageVenues) destinationHrefs.push('/console/venues');
  if (canEditMenu) {
    destinationHrefs.push('/console/menu', '/console/variants', '/console/venue-menu');
  }
  if (canAdjustStock) destinationHrefs.push('/console/stock');
  if (canAdjustStock || canEditMenu) destinationHrefs.push('/console/extras');
  if (canEditMenu) destinationHrefs.push('/console/addons');
  if (canManageStaff) destinationHrefs.push('/console/staff', '/console/shifts');
  if (allows(actor, 'checklist.manage') || allows(actor, 'task.complete')) {
    destinationHrefs.push('/console/checklists', '/console/tasks');
  }
  if (canManageRoles) destinationHrefs.push('/console/roles');
  if (canManageStations) destinationHrefs.push('/console/stations');
  destinationHrefs.push('/console/branding');
  if (allows(actor, 'report.sales')) destinationHrefs.push('/console/reports');
  if (canViewWallet) destinationHrefs.push('/console/wallet');

  const destinations: OverviewCard[] = destinationHrefs
    .filter((href) => canOpenConsolePage(actor, href))
    .map((href, index) => {
      const meta = consolePageMeta(href);
      return {
        href,
        title: CARD_TITLE[href] ?? href,
        description: meta.description,
        icon: meta.icon,
        tone: CARD_TONES[index % CARD_TONES.length] ?? 'slate',
      };
    });

  return (
    <div>
      <ConsoleWelcome
        firstName={greetingName(memberEmail)}
        businessName={business.name}
        isOwner={actor.isOwner}
        statusCopy={STATUS_COPY[business.status] ?? business.status}
        dateLabel={dateLabelFor(new Date())}
        daysLabel="last 30 days"
      />

      {business.status === 'pending' && (
        <div className="vhc-callout" data-tone="warning">
          <div>
            <strong>This business is not live yet</strong>
            <p>
              Customers visiting <code>/{business.slug}</code> see nothing until it is
              activated by Village Headmaster.
            </p>
          </div>
        </div>
      )}

      {business.status === 'suspended' && (
        <div className="vhc-callout" data-tone="danger" role="alert">
          <div>
            <strong>This business is suspended</strong>
            <p>
              Ordering is blocked and the customer site shows a closed message. Contact
              Village Headmaster to restore it.
            </p>
          </div>
        </div>
      )}

      {/* Real figures, or no cards. See lib/console-overview.ts for why. */}
      <ConsoleStats metrics={metrics} />

      <ConsoleDestinationGrid
        cards={destinations}
        hint={`${destinations.length} screen${destinations.length === 1 ? '' : 's'} you can open`}
      />

      {/* The customer-facing site: the one thing an owner shares with a guest. */}
      <section style={{ marginBottom: '1.75rem' }}>
        <div className="vhc-section-head">
          <h2>Your customer site</h2>
        </div>
        <div
          style={{
            display: 'flex',
            gap: '0.75rem',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            padding: '1rem',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ minWidth: '12rem' }}>
            <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 700 }}>
              {business.name}
            </p>
            <p
              style={{
                margin: '0.125rem 0 0',
                fontSize: '0.75rem',
                color: 'var(--color-text-subtle)',
                overflowWrap: 'anywhere',
              }}
            >
              order.vhm.ng/{business.slug}
            </p>
          </div>
          <Link
            href={`/${business.slug}`}
            className="focus-ring"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              minHeight: '2.5rem',
              padding: '0 1rem',
              borderRadius: 'var(--radius-full)',
              background: 'var(--color-accent)',
              color: 'var(--color-on-accent)',
              fontSize: '0.8125rem',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            View customer site
          </Link>
        </div>
      </section>

      {memberships.length > 1 && (
        <section>
          <div className="vhc-section-head">
            <h2>Your businesses ({memberships.length})</h2>
          </div>
          <Card style={{ overflow: 'hidden' }}>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {memberships.map((membership) => (
                <li
                  key={membership.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 'var(--space-3)',
                    padding: 'var(--space-3) var(--space-4)',
                    borderBottom: '1px solid var(--color-border)',
                  }}
                >
                  <span>
                    {membership.name}
                    {membership.id === business.id && (
                      <span
                        style={{
                          marginLeft: 'var(--space-2)',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-text-subtle)',
                        }}
                      >
                        (current)
                      </span>
                    )}
                  </span>
                  {membership.id !== business.id && (
                    <SwitchBusinessForm businessId={membership.id} />
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

/**
 * Business switcher.
 *
 * A plain form posting to a server action, so it works without client JavaScript and
 * cannot be triggered by a prefetch. The action validates the target business
 * against the user's memberships before setting the cookie - a forged value simply
 * fails.
 */
function SwitchBusinessForm({ businessId }: { businessId: string }) {
  return (
    <form action="/console/switch" method="post" style={{ display: 'inline' }}>
      <input type="hidden" name="businessId" value={businessId} />
      <button
        type="submit"
        className="focus-ring"
        style={{
          background: 'none',
          border: 'none',
          padding: 0,
          color: 'var(--color-accent)',
          fontSize: 'var(--text-sm)',
          fontFamily: 'inherit',
          cursor: 'pointer',
          textDecoration: 'underline',
        }}
      >
        Switch
      </button>
    </form>
  );
}
