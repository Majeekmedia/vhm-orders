/**
 * Extras availability page.
 *
 * Guard: `stock.adjust` **or** `menu.edit`. An extra is both inventory and catalogue, and
 * a kitchen lead who can mark turkey as finished should not need catalogue rights to do it.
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
import { ExtrasManager, type ExtraGroupView, type ExtraView } from './extras-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Add-ons â€” Village Headmaster Orders',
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

export default async function ExtrasPage() {
  const context = await getConsoleContext();
  if (!context) notFound();

  const canAdjust = allows(context.actor, 'stock.adjust');
  const canEditMenu = allows(context.actor, 'menu.edit');
  if (!canAdjust && !canEditMenu) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: groupRows }, { data: modifierRows }, { data: linkRows }] = await Promise.all([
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
      .from('item_modifier_groups')
      .select('item_id, group_id')
      .returns<{ item_id: string; group_id: string }[]>(),
  ]);

  /*
   * `modifiers` has no business_id, so rows are filtered by the groups that belong to
   * this business. Doing it here rather than relying on RLS keeps the service-client
   * path honest â€” the service client bypasses RLS, so this filter is the boundary.
   */
  const ownGroupIds = new Set((groupRows ?? []).map((row) => row.id));
  const ownModifiers = (modifierRows ?? []).filter((row) => ownGroupIds.has(row.group_id));

  // How many dishes each group is attached to, for context before switching something off.
  const dishCountByGroup = new Map<string, number>();
  for (const link of linkRows ?? []) {
    if (!ownGroupIds.has(link.group_id)) continue;
    dishCountByGroup.set(link.group_id, (dishCountByGroup.get(link.group_id) ?? 0) + 1);
  }

  const extrasByGroup = new Map<string, ExtraView[]>();
  for (const row of ownModifiers) {
    const list = extrasByGroup.get(row.group_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      priceDeltaKobo: row.price_delta_kobo,
      maxQuantity: row.max_quantity,
      isActive: row.is_active,
      attachedTo: dishCountByGroup.get(row.group_id) ?? 0,
    });
    extrasByGroup.set(row.group_id, list);
  }

  const groups: ExtraGroupView[] = (groupRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isRequired: row.is_required,
    minSelect: row.min_select,
    maxSelect: row.max_select,
    extras: extrasByGroup.get(row.id) ?? [],
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/extras" />
        {canOpenConsolePage(context.actor, '/console/menu') && (
  <Link href="/console/menu" style={{ color: 'var(--color-accent)' }}>
    Menu
  </Link>
)}
        {canOpenConsolePage(context.actor, '/console/stock') && (
  <Link href="/console/stock" style={{ color: 'var(--color-accent)' }}>
    Stock
  </Link>
)}
        {canOpenConsolePage(context.actor, '/console/addons') && (
  <Link href="/console/addons" style={{ color: 'var(--color-accent)' }}>
    Add-on groups
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Add-ons</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Extras offered under {business.name}&apos;s dishes â€” extra beef, plantain, salad and
          so on. Availability here applies to every dish that offers the option.
        </p>
      </header>

      <ExtrasManager
        groups={groups}
        canOpenAddOnGroups={canOpenConsolePage(context.actor, '/console/addons')}
      />

      <RelatedLinks current="/console/extras" />
    </main>
  );
}
