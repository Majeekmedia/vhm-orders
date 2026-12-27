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
import { Banner, Card, SectionHeader } from '@/components/ui';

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

interface Destination {
  readonly href: string;
  readonly title: string;
  readonly body: string;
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
   * Built as a list rather than ten conditional JSX blocks. Order matters: the things a
   * restaurant touches every day come first, and the settings come last.
   */
  const destinations: Destination[] = [];

  if (canSeeOrders) {
    destinations.push({
      href: '/console/orders',
      title: 'Orders',
      body: 'Live orders from guests, and the buttons to move them along.',
    });
  }
  if (canManageVenues) {
    destinations.push({
      href: '/console/venues',
      title: 'Venues and QR codes',
      body: 'Tables, rooms and courts, each with its own QR code.',
    });
  }
  if (canEditMenu) {
    destinations.push({
      href: '/console/menu',
      title: 'Menu',
      body: 'Categories, items, variants and modifiers.',
    });
    destinations.push({
      href: '/console/variants',
      title: 'Variants',
      body: 'Sizes and portions such as Full / Half, with their price difference.',
    });
    destinations.push({
      href: '/console/venue-menu',
      title: 'Venue availability',
      body: 'Offer a dish at some venues and not others, or give it a venue-only price.',
    });
  }
  if (canAdjustStock) {
    destinations.push({
      href: '/console/stock',
      title: 'Stock',
      body: 'Levels, adjustments and the full audit history.',
    });
  }
  if (canAdjustStock || canEditMenu) {
    destinations.push({
      href: '/console/extras',
      title: 'Add-ons',
      body: 'Turn extras like extra beef or salad on and off as stock runs out.',
    });
  }
  if (canEditMenu) {
    destinations.push({
      href: '/console/addons',
      title: 'Add-on groups',
      body: 'Build a list of extras and choose which dishes offer them.',
    });
  }
  if (canManageStaff) {
    destinations.push({
      href: '/console/staff',
      title: 'Staff',
      body: 'Invite staff and see who is in the business.',
    });
    destinations.push({
      href: '/console/shifts',
      title: 'Shifts',
      body: 'Who is on duty at each venue, and when.',
    });
  }
  if (allows(actor, 'checklist.manage') || allows(actor, 'task.complete')) {
    destinations.push({
      href: '/console/checklists',
      title: 'Checklists',
      body: 'Daily and one-off checklists scoped to a venue.',
    });
    destinations.push({
      href: '/console/tasks',
      title: 'Tasks',
      body: "Today's checklists and any one-off tasks assigned to you.",
    });
  }
  if (canManageRoles) {
    destinations.push({
      href: '/console/roles',
      title: 'Roles and permissions',
      body: 'Create your own roles and choose exactly what each may do.',
    });
  }
  if (canManageStations) {
    destinations.push({
      href: '/console/stations',
      title: 'Stations',
      body: 'Bar, Kitchen and more - assign staff so each sees only their station\u2019s orders.',
    });
  }
  destinations.push({
    href: '/console/branding',
    title: 'Branding',
    body: 'Logo, colours and tagline shown to customers.',
  });
  if (allows(actor, 'report.sales')) {
    destinations.push({
      href: '/console/reports',
      title: 'Reports',
      body: 'Sales, commission, top items and staff activity by venue and date.',
    });
  }
  if (canViewWallet) {
    destinations.push({
      href: '/console/wallet',
      title: 'Wallet',
      body: 'Balance, statement and payout requests.',
    });
  }

  return (
    <div>
      <SectionHeader
        title={business.name}
        description={
          <>
            {actor.isOwner ? 'Owner console' : 'Manager console'}
            {' - '}
            {STATUS_COPY[business.status] ?? business.status}
            {' - '}
            <Link href={`/${business.slug}`} style={{ color: 'var(--color-accent)' }}>
              view customer site
            </Link>
          </>
        }
      />

      {business.status === 'pending' && (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <Banner tone="warning" title="This business is not live yet">
            Customers visiting <code>/{business.slug}</code> see nothing until it is activated
            by Village Headmaster.
          </Banner>
        </div>
      )}

      {business.status === 'suspended' && (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <Banner tone="danger" title="This business is suspended">
            Ordering is blocked and the customer site shows a closed message. Contact
            Village Headmaster to restore it.
          </Banner>
        </div>
      )}

      <section style={{ marginBottom: 'var(--space-8)' }}>
        <h2
          style={{
            margin: '0 0 var(--space-3)',
            fontSize: 'var(--text-lg)',
            fontWeight: 'var(--weight-semibold)',
          }}
        >
          Where to go
        </h2>
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-3)',
            gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))',
          }}
        >
          {destinations.map((destination) => (
            <DestinationCard key={destination.href} {...destination} />
          ))}
        </div>
      </section>

      {memberships.length > 1 && (
        <section>
          <h2
            style={{
              margin: '0 0 var(--space-3)',
              fontSize: 'var(--text-lg)',
              fontWeight: 'var(--weight-semibold)',
            }}
          >
            Your businesses ({memberships.length})
          </h2>
          <Card>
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

function DestinationCard({ href, title, body }: Destination) {
  return (
    <Link
      href={href}
      className="focus-ring vh-lift"
      style={{
        display: 'block',
        padding: 'var(--space-4)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--color-surface)',
        textDecoration: 'none',
        color: 'inherit',
      }}
    >
      <span
        style={{
          display: 'block',
          fontWeight: 'var(--weight-semibold)',
          marginBottom: 'var(--space-1)',
          fontSize: 'var(--text-md)',
        }}
      >
        {title}
      </span>
      <span
        style={{
          display: 'block',
          fontSize: 'var(--text-sm)',
          color: 'var(--color-text-subtle)',
        }}
      >
        {body}
      </span>
    </Link>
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
