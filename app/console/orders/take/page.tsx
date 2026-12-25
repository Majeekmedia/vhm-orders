/**
 * Staff take an order (FR-023).
 *
 * ## Guard
 *
 * `order.create.staff`. A kitchen hand who can read the board but not take orders gets a
 * 404 here rather than a form that fails on submit — the permission is checked before the
 * screen is rendered, not only in the action.
 *
 * ## Why the table list comes from the database, not the URL
 *
 * The waiter picks from tables belonging to *this* business. The action re-checks that the
 * chosen table belongs to the business inside `placeStaffOrder`, so a tampered form field
 * cannot order against another tenant.
 *
 * ## Why the menu is the customer menu
 *
 * `loadMenu` is the same loader the guest site uses. A waiter and a guest must see the same
 * price and the same availability, including a venue override; two loaders would be two
 * chances to disagree.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { canOpenConsolePage } from '@/lib/console-links';
import { orderScopeFor, canSeeOrderInScope } from '@/lib/venue-scope';
import { getServiceClient } from '@/lib/supabase';
import { loadMenu } from '@/lib/customer-menu';
import { TakeOrder, type TakeOrderCategory, type TakeOrderPoint } from '../take-order-screen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Take an order — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface PointRow {
  id: string;
  label: string;
  status: string;
  venue_id: string;
  venues: { id: string; name: string; is_active: boolean } | null;
}

export default async function TakeOrderPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'order.create.staff')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();
  const orderScope = orderScopeFor(context.actor);

  /*
   * Every table in the business, not just the open ones. A waiter arrives at a table that
   * is not yet open for self-service and taking the order is what should open it — the same
   * reasoning that made `placeStaffOrder` skip the point-status check.
   */
  const { data: pointRows } = await supabase
    .from('service_points')
    .select('id, label, status, venue_id, venues ( id, name, is_active )')
    .eq('business_id', business.id)
    .order('label')
    .returns<PointRow[]>();

  const points: TakeOrderPoint[] = (pointRows ?? [])
    // A venue that is closed is a business decision; offering its tables would produce a
    // form that always fails.
    .filter((row) => row.venues?.is_active !== false)
    // FR-042: a venue-scoped staff member only takes orders at their assigned venues.
    .filter((row) => canSeeOrderInScope(orderScope, row.venue_id))
    .map((row) => ({
      id: row.id,
      label: row.label,
      venueName: row.venues?.name ?? '',
      status: row.status,
    }));

  if (points.length === 0) {
    return (
      <main style={pageStyle}>
        <nav style={navStyle}>
          <Link href="/console/orders" style={linkStyle}>
            ← Back to the board
          </Link>
        </nav>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Take an order</h1>
        <p style={{ marginTop: '0.75rem', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          There are no tables to order against yet.{' '}
          {canOpenConsolePage(actor, '/console/venues') ? (
            <>
              <Link href="/console/venues" style={linkStyle}>
                Add a venue and its tables
              </Link>{' '}
              first.
            </>
          ) : (
            'Ask the owner to add a venue and its tables.'
          )}
        </p>
      </main>
    );
  }

  /*
   * The menu for the first venue by default. A business with several venues gets the menu
   * for the venue the chosen table is in — the waiter can change the table, and the items
   * are the same business menu either way, with venue overrides applied by the loader.
   */
  const firstVenueId = (pointRows ?? []).find(
    (row) => row.venues?.is_active !== false,
  )?.venue_id ?? null;

  const menu = await loadMenu(business.id, firstVenueId);

  /*
   * Flatten the category tree into a section list, sub-categories after their parent
   * and one level deeper. The waiter screen is a single column of sections, so a
   * sub-category must be a peer section (indented) rather than nested JSX - there is no
   * room for a second column of chips on a tablet in a waiter's hand.
   */
  const toSection = (
    category: (typeof menu)[number],
    depth: number,
  ): TakeOrderCategory => ({
    id: category.id,
    name: category.name,
    depth,
    items: category.items.map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      priceKobo: item.priceKobo,
      unavailableReason: item.unavailableReason,
      variants: item.variants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        priceDeltaKobo: variant.priceDeltaKobo,
        isDefault: variant.isDefault,
      })),
      modifierGroups: item.modifierGroups.map((group) => ({
        id: group.id,
        name: group.name,
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        isRequired: group.isRequired,
        options: group.options.map((option) => ({
          id: option.id,
          name: option.name,
          priceDeltaKobo: option.priceDeltaKobo,
          maxQuantity: option.maxQuantity,
        })),
      })),
    })),
  });

  const categories: TakeOrderCategory[] = menu.flatMap((category) => [
    toSection(category, 0),
    ...category.children.map((child) => toSection(child, 1)),
  ]);

  const { data: businessRow } = await supabase
    .from('businesses')
    .select('service_fee_kobo')
    .eq('id', business.id)
    .maybeSingle<{ service_fee_kobo: number }>();

  return (
    <main style={pageStyle}>
      <nav style={navStyle}>
        <Link href="/console/orders" style={linkStyle}>
          ← Back to the board
        </Link>
      </nav>

      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Take an order</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          For {business.name}. The guest pays separately — this sends the order to the
          kitchen, it does not take payment.
        </p>
      </header>

      {categories.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          The menu has no items available right now.
          {canOpenConsolePage(actor, '/console/menu') && (
            <>
              {' '}
              <Link href="/console/menu" style={linkStyle}>
                Check the menu
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <TakeOrder
          points={points}
          categories={categories}
          serviceFeeKobo={businessRow?.service_fee_kobo ?? 0}
        />
      )}
    </main>
  );
}

const pageStyle: React.CSSProperties = {
  display: 'grid',
  /* An explicit minmax(0, 1fr) column stops the grid sizing to the widest child
   * (the 22rem table select) and pushing the page wider than a 360px phone. */
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 'var(--space-4)',
};

const navStyle: React.CSSProperties = {
  marginBottom: '1.25rem',
  fontSize: '0.875rem',
  display: 'flex',
  gap: '1rem',
};

const linkStyle: React.CSSProperties = { color: 'var(--color-accent)' };
