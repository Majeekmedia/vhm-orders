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
      .select('id, name, status, sort_order')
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

  const categoryViews: MenuCategoryView[] = (categories ?? []).map((category) => ({
    id: category.id,
    name: category.name,
    status: category.status,
    items: itemsByCategory.get(category.id) ?? [],
  }));

  const noStations = stationList.length === 0;

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '60rem',
        margin: '0 auto',
        color: '#0f172a',
      }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <Link href="/console" style={{ color: '#1d4ed8' }}>
          ← Back to console
        </Link>
        <Link href="/console/stock" style={{ color: '#1d4ed8' }}>
          Stock
        </Link>
        <Link href={`/${business.slug}`} style={{ color: '#1d4ed8' }}>
          View customer site
        </Link>
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Menu</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
          Categories and items for {business.name}. Hidden items and closed categories do not
          appear on the customer site.
        </p>
      </header>

      {noStations && (
        <p
          style={{
            margin: '0 0 1.5rem',
            padding: '0.75rem 1rem',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: '#78350f',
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
