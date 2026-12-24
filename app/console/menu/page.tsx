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
import { allows } from '@/lib/policy';
import { getServiceClient } from '@/lib/supabase';
import { MenuManager, type MenuCategoryView, type MenuItemView, type MenuStation } from './menu-manager';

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
  stations: { name: string } | null;
}

export default async function MenuPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'menu.edit')) notFound();

  const { business } = context;
  const supabase = getServiceClient();

  /*
   * Both queries are scoped by business_id even though RLS would also filter them.
   * The service client bypasses RLS, so this filter is the only thing preventing a
   * cross-tenant read here — it is not belt-and-braces, it is the belt.
   */
  const [{ data: categories }, { data: items }, { data: stations }] = await Promise.all([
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
        'id, name, description, base_price_kobo, status, is_stock_tracked, stock_qty, low_stock_threshold, sort_order, category_id, stations ( name )',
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
  ]);

  const stationList: MenuStation[] = (stations ?? []).map((station) => ({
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
      stationName: item.stations?.name ?? null,
    };
    const bucket = itemsByCategory.get(item.category_id);
    if (bucket) bucket.push(view);
    else itemsByCategory.set(item.category_id, [view]);
  }

  const rows = categories ?? [];
  const categoryViews: MenuCategoryView[] = rows
    .filter((category) => category.parent_id === null)
    .map((category) => ({
      id: category.id,
      name: category.name,
      status: category.status,
      items: itemsByCategory.get(category.id) ?? [],
      children: rows
        .filter((child) => child.parent_id === category.id)
        .map((child) => ({
          id: child.id,
          name: child.name,
          status: child.status,
          items: itemsByCategory.get(child.id) ?? [],
          children: [],
        })),
    }));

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

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '60rem',
        margin: '0 auto',
        color: 'var(--color-text)',
      }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <Link href="/console" style={{ color: 'var(--color-accent)' }}>
          ← Back to console
        </Link>
        <Link href="/console/stock" style={{ color: 'var(--color-accent)' }}>
          Stock
        </Link>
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
          This business has no preparation stations yet. Items will still be sellable, but
          orders cannot be routed to a kitchen or bar until stations exist. Stations are
          created with the business; if this is unexpected, contact Village Headmaster.
        </p>
      )}

      <MenuManager categories={categoryViews} stations={stationList} canEdit />
    </main>
  );
}
