/**
 * Per-venue availability and pricing (FR-013).
 *
 * FR-013: "An item may be offered at some venues and not others, and may carry a
 * venue-specific price overriding the business price." This is the screen that sets
 * that, backed by `venue_items` (sparse: no row means offered at the business price).
 *
 * Guard: `menu.edit`, the same as the menu and variants screens.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { allows } from '@/lib/policy';
import { canOpenConsolePage } from '@/lib/console-links';
import { getServiceClient } from '@/lib/supabase';
import { VenueMenuManager, type VenueMenuDish, type VenueMenuGroup, type VenueMenuVenue } from './venue-menu-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Venue availability — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface ItemRow {
  id: string;
  name: string;
  base_price_kobo: number;
  category_id: string;
  station_id: string | null;
  menu_categories: { name: string } | null;
}

interface VenueRow {
  id: string;
  name: string;
  is_active: boolean;
}

interface OverrideRow {
  venue_id: string;
  item_id: string;
  is_available: boolean;
  price_override_kobo: number | null;
}

export default async function VenueMenuPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'menu.edit')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: itemRows }, { data: venueRows }, { data: overrideRows }, { data: categoryRows }, { data: stationRows }] = await Promise.all([
    supabase
      .from('menu_items')
      .select('id, name, base_price_kobo, category_id, station_id, menu_categories ( name )')
      .eq('business_id', business.id)
      .neq('status', 'archived')
      .order('name')
      .returns<ItemRow[]>(),
    supabase
      .from('venues')
      .select('id, name, is_active')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<VenueRow[]>(),
    supabase
      .from('venue_items')
      .select('venue_id, item_id, is_available, price_override_kobo')
      .returns<OverrideRow[]>(),
    supabase
      .from('menu_categories')
      .select('id, name')
      .eq('business_id', business.id)
      .neq('status', 'archived')
      .order('sort_order')
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from('stations')
      .select('id, name')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<{ id: string; name: string }[]>(),
  ]);

  /* `venue_items` has no business_id, so filter to this business's own venues and items. */
  const ownVenueIds = new Set((venueRows ?? []).map((row) => row.id));
  const ownItemIds = new Set((itemRows ?? []).map((row) => row.id));
  const overrides = (overrideRows ?? []).filter(
    (row) => ownVenueIds.has(row.venue_id) && ownItemIds.has(row.item_id),
  );

  const byVenue = new Map<string, VenueMenuVenue['overrides'][number][]>();
  for (const row of overrides) {
    const list = byVenue.get(row.venue_id) ?? [];
    list.push({
      itemId: row.item_id,
      offered: row.is_available,
      priceOverrideKobo: row.price_override_kobo,
    });
    byVenue.set(row.venue_id, list);
  }

  const venues = (venueRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isActive: row.is_active,
    overrides: byVenue.get(row.id) ?? [],
  }));

  const dishes: VenueMenuDish[] = (itemRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    basePriceKobo: row.base_price_kobo,
    categoryName: row.menu_categories?.name ?? 'Uncategorised',
    categoryId: row.category_id,
    stationId: row.station_id,
  }));

  /*
   * The groups a bulk visibility change can act on: a whole category or a whole
   * station's dishes. Built from the same loaded rows, so a group can never name an id
   * that is not on the screen.
   */
  const groups: VenueMenuGroup[] = [
    ...(categoryRows ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      kind: 'category' as const,
      itemCount: (itemRows ?? []).filter((item) => item.category_id === row.id).length,
    })),
    ...(stationRows ?? []).map((row) => ({
      id: row.id,
      label: `${row.name} dishes`,
      kind: 'station' as const,
      itemCount: (itemRows ?? []).filter((item) => item.station_id === row.id).length,
    })),
  ].filter((group) => group.itemCount > 0);

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/venue-menu" />
        {canOpenConsolePage(context.actor, '/console/menu') && (
  <Link href="/console/menu" style={{ color: 'var(--color-accent)' }}>
    Menu
  </Link>
)}
        {canOpenConsolePage(context.actor, '/console/venues') && (
  <Link href="/console/venues" style={{ color: 'var(--color-accent)' }}>
    Venues
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Venue availability and pricing</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          By default every dish is offered at every venue at its business price. Turn a
          dish off for one venue, or give it a different price only there.
        </p>
      </header>

      {venues.length === 0 || dishes.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Add at least one venue and one dish to set per-venue availability.
        </p>
      ) : (
        <VenueMenuManager venues={venues} dishes={dishes} groups={groups} />
      )}

      <RelatedLinks current="/console/venue-menu" />
    </main>
  );
}
