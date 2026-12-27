/**
 * Add-on groups page.
 *
 * Guard: `menu.edit`, because this screen changes the catalogue structure. Switching an
 * existing option off lives on `/console/extras`, which accepts `stock.adjust` too â€” that
 * is running out of food, not editing the menu.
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
import { AddOnManager, type AddOnGroupView, type DishView } from './addon-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Add-on groups â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface GroupRow {
  id: string;
  name: string;
  is_required: boolean;
  min_select: number;
  max_select: number;
  sort_order: number;
}

interface ModifierRow {
  id: string;
  group_id: string;
  name: string;
  price_delta_kobo: number;
  max_quantity: number;
  is_active: boolean;
  sort_order: number;
}

interface ItemRow {
  id: string;
  name: string;
  status: string;
  menu_categories: { name: string } | null;
}

export default async function AddOnsPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'menu.edit')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: groupRows }, { data: modifierRows }, { data: itemRows }, { data: linkRows }] =
    await Promise.all([
      supabase
        .from('modifier_groups')
        .select('id, name, is_required, min_select, max_select, sort_order')
        .eq('business_id', business.id)
        .order('sort_order')
        .returns<GroupRow[]>(),
      supabase
        .from('modifiers')
        .select('id, group_id, name, price_delta_kobo, max_quantity, is_active, sort_order')
        .order('sort_order')
        .returns<ModifierRow[]>(),
      supabase
        .from('menu_items')
        .select('id, name, status, menu_categories ( name )')
        .eq('business_id', business.id)
        .neq('status', 'archived')
        .order('name')
        .returns<ItemRow[]>(),
      supabase
        .from('item_modifier_groups')
        .select('item_id, group_id')
        .returns<{ item_id: string; group_id: string }[]>(),
    ]);

  /*
   * `modifiers` and `item_modifier_groups` carry no business id of their own. They are
   * filtered by the groups that belong to this business, because the service client
   * bypasses RLS â€” this filter is the boundary, not a nicety.
   */
  const ownGroupIds = new Set((groupRows ?? []).map((row) => row.id));
  const ownModifiers = (modifierRows ?? []).filter((row) => ownGroupIds.has(row.group_id));
  const ownItemIds = new Set((itemRows ?? []).map((row) => row.id));
  const ownLinks = (linkRows ?? []).filter(
    (row) => ownGroupIds.has(row.group_id) && ownItemIds.has(row.item_id),
  );

  const optionsByGroup = new Map<string, AddOnGroupView['options'][number][]>();
  for (const row of ownModifiers) {
    const list = optionsByGroup.get(row.group_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      priceDeltaKobo: row.price_delta_kobo,
      maxQuantity: row.max_quantity,
      isActive: row.is_active,
    });
    optionsByGroup.set(row.group_id, list);
  }

  const itemsByGroup = new Map<string, string[]>();
  for (const link of ownLinks) {
    const list = itemsByGroup.get(link.group_id) ?? [];
    list.push(link.item_id);
    itemsByGroup.set(link.group_id, list);
  }

  const groups: AddOnGroupView[] = (groupRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isRequired: row.is_required,
    minSelect: row.min_select,
    maxSelect: row.max_select,
    options: optionsByGroup.get(row.id) ?? [],
    attachedItemIds: itemsByGroup.get(row.id) ?? [],
  }));

  const dishes: DishView[] = (itemRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    categoryName: row.menu_categories?.name ?? 'Uncategorised',
    status: row.status,
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/addons" />
        {canOpenConsolePage(context.actor, '/console/menu') && (
  <Link href="/console/menu" style={{ color: 'var(--color-accent)' }}>
    Menu
  </Link>
)}
        {canOpenConsolePage(context.actor, '/console/extras') && (
  <Link href="/console/extras" style={{ color: 'var(--color-accent)' }}>
    Availability
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Add-on groups</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Build a list of extras once, then choose which of {business.name}&apos;s dishes
          offer it. A drink stays unticked and never shows them.
        </p>
      </header>

      <AddOnManager groups={groups} dishes={dishes} />

      <RelatedLinks current="/console/addons" />
    </main>
  );
}
