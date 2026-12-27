/**
 * Variant editor (FR-011).
 *
 * An item with variants must have one chosen before it can be added; the catalogue
 * resolver refuses it otherwise. This is the screen that creates them â€” previously
 * `menu_variants` could only be populated by SQL, so a manager could not add
 * "Full / Half" to a dish.
 *
 * Guard: `menu.edit`, the same as the menu screen.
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
import { VariantManager, type VariantItemView } from './variant-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Variants â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface ItemRow {
  id: string;
  name: string;
  base_price_kobo: number;
  status: 'active' | 'hidden' | 'archived';
  menu_categories: { name: string } | null;
}

interface VariantRow {
  id: string;
  item_id: string;
  name: string;
  price_delta_kobo: number;
  is_default: boolean;
  sort_order: number;
}

export default async function VariantsPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'menu.edit')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: itemRows }, { data: variantRows }] = await Promise.all([
    supabase
      .from('menu_items')
      .select('id, name, base_price_kobo, status, menu_categories ( name )')
      .eq('business_id', business.id)
      .neq('status', 'archived')
      .order('name')
      .returns<ItemRow[]>(),
    supabase
      .from('menu_variants')
      .select('id, item_id, name, price_delta_kobo, is_default, sort_order')
      .order('sort_order')
      .returns<VariantRow[]>(),
  ]);

  const ownItemIds = new Set((itemRows ?? []).map((row) => row.id));
  const variantsByItem = new Map<string, VariantItemView['variants'][number][]>();
  for (const row of variantRows ?? []) {
    // `menu_variants` has no business_id; membership is proved through the item it
    // hangs off, and only that item's business can be ours.
    if (!ownItemIds.has(row.item_id)) continue;
    const list = variantsByItem.get(row.item_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      priceDeltaKobo: row.price_delta_kobo,
      isDefault: row.is_default,
      sortOrder: row.sort_order,
    });
    variantsByItem.set(row.item_id, list);
  }

  const items: VariantItemView[] = (itemRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    basePriceKobo: row.base_price_kobo,
    status: row.status,
    categoryName: row.menu_categories?.name ?? 'Uncategorised',
    variants: variantsByItem.get(row.id) ?? [],
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/variants" />
        {canOpenConsolePage(context.actor, '/console/menu') && (
  <Link href="/console/menu" style={{ color: 'var(--color-accent)' }}>
    Menu
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Variants</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Give a dish size or portion choices such as Full / Half. Once a dish has
          variants, a customer must choose one before it can be added to an order.
        </p>
      </header>

      <VariantManager items={items} />

      <RelatedLinks current="/console/variants" />
    </main>
  );
}
