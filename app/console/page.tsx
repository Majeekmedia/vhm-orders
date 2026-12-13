/**
 * Owner / manager console — overview.
 *
 * Every page under `/console` follows the same guard order, and the order matters:
 *
 *   1. **Session.** No user → 404 (not a redirect; see the note below).
 *   2. **Membership.** The business comes from the user's membership row, never the
 *      URL. A user with no membership has nowhere to go.
 *   3. **Permission.** `can(actor, permission)` — the same policy layer everything
 *      else uses, so the console cannot drift from the API's rules.
 *
 * Why 404 rather than redirecting to `/login`: an unauthenticated visitor should not
 * learn that `/console` exists. The login form is reachable by knowing the URL.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { getSignedInUser } from '@/lib/auth';
import { allows } from '@/lib/policy';
import { formatNaira } from '@/components/tenant-storefront';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Console — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

const STATUS_COPY: Record<string, string> = {
  active: 'Live — customers can order',
  pending: 'Not live yet — finish setup before sharing the link',
  suspended: 'Suspended — customers cannot order',
};

export default async function ConsoleOverviewPage() {
  const context = await getConsoleContext();

  if (!context) {
    /*
     * Two different people reach this branch, and they deserve different pages.
     *
     *   - Not signed in        → 404. An anonymous visitor must not learn that
     *                            `/console` exists.
     *   - Signed in, no business → a real explanation. A staff member who was just
     *                            invited, or whose membership was deactivated, needs
     *                            to know that rather than see a 404 that looks like
     *                            the platform is broken.
     */
    const user = await getSignedInUser();
    if (!user) notFound();

    return (
      <main
        style={{
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          padding: '2rem',
          maxWidth: '32rem',
          margin: '0 auto',
        }}
      >
        <h1 style={{ fontSize: '1.25rem', marginTop: 0 }}>No business linked to this account</h1>
        <p style={{ fontSize: '0.875rem', color: '#475569' }}>
          You are signed in as <strong>{user.email ?? 'unknown'}</strong>, but this account
          is not attached to a business yet.
        </p>
        <p style={{ fontSize: '0.875rem', color: '#475569' }}>
          If you were invited to a business, ask its owner to check that your invitation
          has been accepted. If you believe this is a mistake, contact Village Headmaster.
        </p>
      </main>
    );
  }

  const { actor, business, memberships } = context;

  // Gate on a permission that any console user must hold, not on a role name.
  if (!allows(actor, 'report.sales')) notFound();

  const canEditMenu = allows(actor, 'menu.edit');
  const canAdjustStock = allows(actor, 'stock.adjust');
  const canManageStaff = allows(actor, 'staff.manage');
  const canManageRoles = allows(actor, 'role.manage');
  const canViewWallet = allows(actor, 'wallet.view');
  const canManageVenues = allows(actor, 'venue.manage');
  const canSeeOrders =
    allows(actor, 'order.read.all') || allows(actor, 'order.read.venue');

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '56rem',
        margin: '0 auto',
        color: '#0f172a',
      }}
    >
      <header style={{ marginBottom: '2rem' }}>
        <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {actor.isOwner ? 'Owner console' : 'Manager console'}
        </p>
        <h1 style={{ margin: '0.25rem 0 0', fontSize: '1.5rem' }}>{business.name}</h1>
        <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
          {STATUS_COPY[business.status] ?? business.status}
          {' · '}
          <Link href={`/${business.slug}`} style={{ color: '#1d4ed8' }}>
            view customer site
          </Link>
        </p>
      </header>

      {business.status === 'pending' && (
        <p
          style={{
            margin: '0 0 2rem',
            padding: '0.75rem 1rem',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: '#78350f',
          }}
        >
          This business is not live. Customers visiting <code>/{business.slug}</code> see
          nothing until it is activated by Village Headmaster.
        </p>
      )}

      {business.status === 'suspended' && (
        <p
          style={{
            margin: '0 0 2rem',
            padding: '0.75rem 1rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: '#991b1b',
          }}
        >
          This business is suspended. Ordering is blocked and the customer site shows a
          closed message. Contact Village Headmaster to restore it.
        </p>
      )}

      <section style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1.125rem', marginBottom: '0.75rem' }}>Where to go</h2>
        <div
          style={{
            display: 'grid',
            gap: '0.75rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))',
          }}
        >
          {canEditMenu && (
            <ConsoleCard
              href="/console/menu"
              title="Menu"
              body="Categories, items, variants and modifiers."
            />
          )}
          {canAdjustStock && (
            <ConsoleCard
              href="/console/stock"
              title="Stock"
              body="Levels, adjustments and the full audit history."
            />
          )}
          {(canAdjustStock || canEditMenu) && (
            <ConsoleCard
              href="/console/extras"
              title="Add-ons"
              body="Turn extras like extra beef or salad on and off as stock runs out."
            />
          )}
          {canEditMenu && (
            <ConsoleCard
              href="/console/addons"
              title="Add-on groups"
              body="Build a list of extras and choose which dishes offer them."
            />
          )}
          {canManageVenues && (
            <ConsoleCard
              href="/console/venues"
              title="Venues and QR codes"
              body="Tables, rooms and courts, each with its own QR code."
            />
          )}
          {canSeeOrders && (
            <ConsoleCard
              href="/console/orders"
              title="Orders"
              body="Live orders from guests, and the buttons to move them along."
            />
          )}
          {canManageStaff && (
            <ConsoleCard
              href="/console/staff"
              title="Staff and roles"
              body="Invite staff, assign venues, edit permissions."
            />
          )}
          {canManageRoles && (
            <ConsoleCard
              href="/console/roles"
              title="Roles and permissions"
              body="Create your own roles and choose exactly what each may do."
            />
          )}
          {canViewWallet && (
            <ConsoleCard
              href="/console/wallet"
              title="Wallet"
              body="Balance, statement and payout requests."
            />
          )}
          <ConsoleCard
            href="/console/branding"
            title="Branding"
            body="Logo, colours and tagline shown to customers."
          />
        </div>
      </section>

      {memberships.length > 1 && (
        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.125rem', marginBottom: '0.75rem' }}>
            Your businesses ({memberships.length})
          </h2>
          <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.875rem' }}>
            {memberships.map((membership) => (
              <li key={membership.id} style={{ marginBottom: '0.25rem' }}>
                {membership.id === business.id ? (
                  <strong>{membership.name} (current)</strong>
                ) : (
                  <SwitchBusinessForm businessId={membership.id} name={membership.name} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 style={{ fontSize: '1.125rem', marginBottom: '0.75rem' }}>What you can do here</h2>
        <p style={{ margin: 0, fontSize: '0.875rem', color: '#475569' }}>
          Actions are gated by your role. If a section is missing, your role does not
          include its permission — ask the business owner to update it.
        </p>
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
          Example money formatting for consistency: {formatNaira(250_000)}
        </p>
      </section>
    </main>
  );
}

function ConsoleCard({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <Link
      href={href}
      style={{
        display: 'block',
        padding: '1rem',
        border: '1px solid #e2e8f0',
        borderRadius: 8,
        background: '#ffffff',
        textDecoration: 'none',
        color: 'inherit',
      }}
    >
      <span style={{ display: 'block', fontWeight: 600, marginBottom: '0.25rem' }}>{title}</span>
      <span style={{ display: 'block', fontSize: '0.8125rem', color: '#64748b' }}>{body}</span>
    </Link>
  );
}

/**
 * Business switcher.
 *
 * A plain form posting to a server action, so it works without client JavaScript and
 * cannot be triggered by a prefetch. The action validates the target business
 * against the user's memberships before setting the cookie — a forged value simply
 * fails.
 */
function SwitchBusinessForm({ businessId, name }: { businessId: string; name: string }) {
  return (
    <form action="/console/switch" method="post" style={{ display: 'inline' }}>
      <input type="hidden" name="businessId" value={businessId} />
      <button
        type="submit"
        style={{
          background: 'none',
          border: 'none',
          padding: 0,
          color: '#1d4ed8',
          cursor: 'pointer',
          font: 'inherit',
          textDecoration: 'underline',
        }}
      >
        Switch to {name}
      </button>
    </form>
  );
}
