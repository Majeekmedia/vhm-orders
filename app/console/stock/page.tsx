/**
 * Stock page (FR-048 â€“ FR-050).
 *
 * Guard: `stock.adjust`, not `menu.edit`. A manager holds both; a cashier may hold
 * neither; a kitchen lead might hold `stock.adjust` without `menu.edit`, which is the
 * combination this separation makes possible.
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
import { StockManager, type AdjustmentView, type StockItemView } from './stock-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Stock â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface ItemRow {
  id: string;
  name: string;
  is_stock_tracked: boolean;
  stock_qty: number;
  low_stock_threshold: number;
  low_stock_alerted_at: string | null;
  menu_categories: { name: string } | null;
}

interface AdjustmentRow {
  id: number;
  delta: number;
  reason: string;
  note: string;
  created_at: string;
  menu_items: { name: string } | null;
}

export default async function StockPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'stock.adjust')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: items }, { data: adjustments }] = await Promise.all([
    supabase
      .from('menu_items')
      .select(
        'id, name, is_stock_tracked, stock_qty, low_stock_threshold, low_stock_alerted_at, menu_categories ( name )',
      )
      .eq('business_id', business.id)
      .neq('status', 'archived')
      .order('name')
      .returns<ItemRow[]>(),
    supabase
      .from('stock_adjustments')
      .select('id, delta, reason, note, created_at, menu_items ( name )')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(25)
      .returns<AdjustmentRow[]>(),
  ]);

  const itemViews: StockItemView[] = (items ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    categoryName: item.menu_categories?.name ?? '',
    isStockTracked: item.is_stock_tracked,
    stockQty: item.stock_qty,
    lowStockThreshold: item.low_stock_threshold,
    lowStockAlertedAt: item.low_stock_alerted_at,
  }));

  const adjustmentViews: AdjustmentView[] = (adjustments ?? []).map((row) => ({
    id: String(row.id),
    itemName: row.menu_items?.name ?? '(deleted item)',
    delta: row.delta,
    reason: row.reason,
    note: row.note,
    createdAt: row.created_at,
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/stock" />
        {canOpenConsolePage(context.actor, '/console/menu') && (
  <Link href="/console/menu" style={{ color: 'var(--color-accent)' }}>
    Menu
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Stock</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Track how many of an item {business.name} has left. A tracked item at zero is
          shown as sold out and cannot be ordered.
        </p>
      </header>

      <StockManager
        items={itemViews}
        recentAdjustments={adjustmentViews}
        canOpenMenu={canOpenConsolePage(context.actor, '/console/menu')}
      />

      <RelatedLinks current="/console/stock" />
    </main>
  );
}
