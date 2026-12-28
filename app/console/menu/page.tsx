/**
 * Menu management page (FR-010 – FR-014).
 *
 * Guard: session → membership → `menu.edit`. A user with only `menu.read` (a waiter)
 * gets a 404 rather than a read-only menu, because this page is the editor; the
 * read-only menu is the customer site and the staff board.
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
import { canEditCategories, menuEditScopeFor } from '@/lib/station-scope';
import {
  MenuManager,
  type AddOnGroupSummary,
  type CategoryOption,
} from './menu-manager';
import type { MenuCategoryView, MenuItemView, MenuStation, MenuVariantView } from './menu-types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Menu — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface CategoryRow {
  id: string;
  name: string;
  status: 'active' | 'hidden' | 'archived';
  sort_order: number;
  parent_id: string | null;
}

interface ItemRow {
  id: string;
  name: string;
  description: string;
  base_price_kobo: number;
  status: 'active' | 'hidden' | 'archived';
  is_stock_tracked: boolean;
  stock_qty: number;
  low_stock_threshold: number;
  sort_order: number;
  category_id: string;
  station_id: string | null;
  stations: { name: string } | null;
}

export default async function MenuPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  const scope = menuEditScopeFor(context.actor);
  if (scope.kind === 'none') notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  /*
   * Every query is scoped by business_id even though RLS would also filter. The
   * service client bypasses RLS, so this filter is the only thing preventing a
   * cross-tenant read here — it is not belt-and-braces, it is the belt.
   *
   * Variants, add-on groups and the item-to-group links are loaded in the same pass
   * (client feedback, 2026-12-27): the item panel shows a dish's variants and add-ons
   * in place, so they cannot be a second round trip when the owner clicks a row.
   */
  const [
    { data: categories },
    { data: items },
    { data: stations },
    { data: variantRows },
    { data: groupRows },
    { data: modifierRows },
  ] = await Promise.all([
    supabase
      .from('menu_categories')
      .select('id, name, status, sort_order, parent_id')
      .eq('business_id', business.id)
      .neq('status', 'archived')
      .order('sort_order')
      .returns<CategoryRow[]>(),
    supabase
      .from('menu_items')
      .select(
        'id, name, description, base_price_kobo, status, is_stock_tracked, stock_qty, low_stock_threshold, sort_order, category_id, station_id, stations ( name )',
      )
      .eq('business_id', business.id)
      .neq('status', 'archived')
      .order('sort_order')
      .returns<ItemRow[]>(),
    supabase
      .from('stations')
      .select('id, name')
      .eq('business_id', business.id)
      .eq('is_active', true)
      .order('sort_order')
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from('menu_variants')
      .select('id, item_id, name, price_delta_kobo, is_default')
      .order('sort_order')
      .returns<{
        id: string;
        item_id: string;
        name: string;
        price_delta_kobo: number;
        is_default: boolean;
      }[]>(),
    supabase
      .from('modifier_groups')
      .select('id, name')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from('modifiers')
      .select('id, group_id')
      .returns<{ id: string; group_id: string }[]>(),
  ]);

  /*
   * `modifiers` and `item_modifier_groups` carry no business id of their own, so they
   * are filtered by the groups that belong to this business. The service client
   * bypasses RLS; this filter is the boundary.
   */
  const ownGroupIds = new Set((groupRows ?? []).map((group) => group.id));

  const optionCountByGroup = new Map<string, number>();
  for (const modifier of modifierRows ?? []) {
    if (!ownGroupIds.has(modifier.group_id)) continue;
    optionCountByGroup.set(modifier.group_id, (optionCountByGroup.get(modifier.group_id) ?? 0) + 1);
  }

  const addOnGroups: AddOnGroupSummary[] = (groupRows ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    optionCount: optionCountByGroup.get(group.id) ?? 0,
  }));

  const { data: linkRows } = await supabase
    .from('item_modifier_groups')
    .select('item_id, group_id')
    .returns<{ item_id: string; group_id: string }[]>();

  const ownItemIds = new Set((items ?? []).map((item) => item.id));
  const attachedGroupIdsByItem: Record<string, string[]> = {};
  for (const link of linkRows ?? []) {
    if (!ownGroupIds.has(link.group_id) || !ownItemIds.has(link.item_id)) continue;
    (attachedGroupIdsByItem[link.item_id] ??= []).push(link.group_id);
  }

  const variantsByItem = new Map<string, MenuVariantView[]>();
  for (const row of variantRows ?? []) {
    // `menu_variants` carries no business id; it is reached only through its item, and
    // an item from another tenant must not contribute a variant here.
    if (!ownItemIds.has(row.item_id)) continue;
    const variant: MenuVariantView = {
      id: row.id,
      name: row.name,
      priceDeltaKobo: row.price_delta_kobo,
      isDefault: row.is_default,
    };
    const bucket = variantsByItem.get(row.item_id);
    if (bucket) bucket.push(variant);
    else variantsByItem.set(row.item_id, [variant]);
  }

  /*
   * The station picker offered on every item form. A station editor only sees their
   * own stations — the list from which an item can be chosen — so a dish can never be
   * created (or moved) onto a station they do not work. Same rule as the action.
   */
  const stationList: MenuStation[] = (stations ?? [])
    .filter((station) => scope.kind === 'all' || scope.stationIds.has(station.id))
    .map((station) => ({
      id: station.id,
      name: station.name,
    }));

  const itemsByCategory = new Map<string, MenuItemView[]>();
  for (const item of items ?? []) {
    const view: MenuItemView = {
      id: item.id,
      name: item.name,
      description: item.description,
      priceKobo: item.base_price_kobo,
      status: item.status,
      isStockTracked: item.is_stock_tracked,
      stockQty: item.stock_qty,
      lowStockThreshold: item.low_stock_threshold,
      stationId: item.station_id,
      stationName: item.stations?.name ?? null,
      categoryId: item.category_id,
      variants: variantsByItem.get(item.id) ?? [],
    };
    const bucket = itemsByCategory.get(item.category_id);
    if (bucket) bucket.push(view);
    else itemsByCategory.set(item.category_id, [view]);
  }

  /*
   * A station-scoped editor (menu.edit.station) sees only the dishes made at the
   * station(s) they work — the same narrowing `order.read.station` gives the board.
   * The remaining dishes belong to another station and are simply not offered to them;
   * the server actions enforce the same rule, so this is presentation, not the control.
   * Categories with no visible dish are dropped below so no empty section is shown.
   */
  const visibleItemsByCategory = new Map<string, MenuItemView[]>();
  for (const [categoryId, list] of itemsByCategory) {
    const scoped = scope.kind === 'stations'
      ? list.filter((item) => item.stationId !== null && scope.stationIds.has(item.stationId))
      : list;
    if (scoped.length > 0) visibleItemsByCategory.set(categoryId, scoped);
  }

  const rows = categories ?? [];
  const categoryViews: MenuCategoryView[] = rows
    .filter((category) => category.parent_id === null)
    .map((category) => ({
      id: category.id,
      name: category.name,
      status: category.status,
      items: visibleItemsByCategory.get(category.id) ?? [],
      children: rows
        .filter((child) => child.parent_id === category.id)
        .map((child) => ({
          id: child.id,
          name: child.name,
          status: child.status,
          items: visibleItemsByCategory.get(child.id) ?? [],
          children: [],
        })),
    }))
    .filter((category) => category.items.length > 0 || (category.children ?? []).some((child) => child.items.length > 0));

  /*
   * A sub-category whose parent is archived or missing must still be reachable in the
   * editor, otherwise its dishes would be editable only by SQL. It is promoted to top
   * level, the same rule the customer loader applies.
   */
  const topIds = new Set(categoryViews.map((category) => category.id));
  for (const category of rows) {
    if (category.parent_id === null) continue;
    if (rows.some((row) => row.id === category.parent_id)) continue;
    if (topIds.has(category.id)) continue;
    categoryViews.push({
      id: category.id,
      name: category.name,
      status: category.status,
      items: itemsByCategory.get(category.id) ?? [],
      children: [],
    });
  }

  const noStations = stationList.length === 0;
  const canManageStations = canOpenConsolePage(context.actor, '/console/stations');

  /*
   * A station editor (menu.edit.station) sees the menu, but may only change the dishes
   * made at their station(s). Everything that changes the menu's SHAPE — categories,
   * per-venue availability, the venue-level add-on pages — stays with a whole-menu
   * editor. Passing flags rather than ids keeps the rule in `lib/station-scope.ts`.
   */
  const fullMenuEditor = canEditCategories(scope);
  const scopedStationNames = stationList
    .filter((station) => scope.kind === 'stations' && scope.stationIds.has(station.id))
    .map((station) => station.name);

  /*
   * Links the item panel cannot compute itself: it is a client component, so it gets the
   * already-filtered destinations from the server. `canOpenConsolePage` is the same
   * check the pages' own guards use, so a link here can never 404.
   */
  const addOnPageLink = canOpenConsolePage(context.actor, '/console/addons')
    ? { href: '/console/addons', label: 'Add-on groups' }
    : null;
  const extrasPageLink = canOpenConsolePage(context.actor, '/console/extras')
    ? { href: '/console/extras', label: 'Add-ons availability' }
    : null;

  /*
   * Every non-archived category, flat, for the item panel's "category" select: a dish
   * can be moved between any two categories of the business, including into and out of
   * a sub-category. `parentName` lets the select show "Drinks > Alcoholic" so the
   * option is identifiable when two categories share a name in different branches.
   */
  const nameById = new Map(rows.map((row) => [row.id, row.name] as const));
  const categoryOptions: CategoryOption[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    parentName: row.parent_id === null ? null : (nameById.get(row.parent_id) ?? null),
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/menu" />
        {canOpenConsolePage(context.actor, '/console/stock') && (
  <Link href="/console/stock" style={{ color: 'var(--color-accent)' }}>
    Stock
  </Link>
)}
        <Link href={`/${business.slug}`} style={{ color: 'var(--color-accent)' }}>
          View customer site
        </Link>
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Menu</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Categories and items for {business.name}. Hidden items and closed categories do not
          appear on the customer site.
        </p>
      </header>

      {noStations && (
        <p
          style={{
            margin: '0 0 1.5rem',
            padding: '0.75rem 1rem',
            background: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning-border)',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: 'var(--color-warning)',
          }}
        >
          This business has no preparation stations yet. Items are still sellable, but
          orders cannot be routed to a kitchen or bar until stations exist.
          {canManageStations && (
            <>
              {' '}
              <Link href="/console/stations" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                Create a station
              </Link>
              .
            </>
          )}
        </p>
      )}

      {!fullMenuEditor && (
        <p
          style={{
            margin: '0 0 1.5rem',
            padding: '0.75rem 1rem',
            background: 'var(--color-surface-tint)',
            border: '1px solid var(--color-border)',
            borderLeft: '3px solid var(--color-accent)',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: 'var(--color-text-muted)',
          }}
        >
          You can edit the dishes made at{' '}
          <strong>{scopedStationNames.length > 0 ? scopedStationNames.join(', ') : 'your station'}</strong>.
          Categories and other stations are read-only for you.
        </p>
      )}

      <MenuManager
        categories={categoryViews}
        stations={stationList}
        categoryOptions={categoryOptions}
        addOnGroups={addOnGroups}
        attachedGroupIdsByItem={attachedGroupIdsByItem}
        addOnPageLink={addOnPageLink}
        extrasPageLink={extrasPageLink}
        canEdit
        canEditCategories={fullMenuEditor}
        canAdjustStock={allows(context.actor, 'stock.adjust')}
      />

      <RelatedLinks current="/console/menu" />
    </main>
  );
}
