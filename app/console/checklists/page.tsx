/**
 * Checklists page (FR-045). Guard: `checklist.manage`.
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
import { ChecklistsManager, type ChecklistView, type VenueOption } from './checklists-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checklists â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface ChecklistRow {
  id: string;
  name: string;
  venue_id: string | null;
  recurrence: 'daily' | 'once';
  venues: { name: string } | null;
}

interface ItemRow {
  id: string;
  checklist_id: string;
  title: string;
  instructions: string | null;
  sort_order: number;
}

export default async function ChecklistsPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'checklist.manage')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: checklistRows }, { data: itemRows }, { data: venueRows }] = await Promise.all([
    supabase
      .from('checklists')
      .select('id, name, venue_id, recurrence, venues ( name )')
      .eq('business_id', business.id)
      .eq('status', 'active')
      .order('name')
      .returns<ChecklistRow[]>(),
    supabase
      .from('checklist_items')
      .select('id, checklist_id, title, instructions, sort_order')
      .order('sort_order')
      .returns<ItemRow[]>(),
    supabase.from('venues').select('id, name').eq('business_id', business.id).order('sort_order').returns<VenueOption[]>(),
  ]);

  const ownIds = new Set((checklistRows ?? []).map((row) => row.id));
  const itemsByChecklist = new Map<string, ItemRow[]>();
  for (const item of itemRows ?? []) {
    if (!ownIds.has(item.checklist_id)) continue;
    const list = itemsByChecklist.get(item.checklist_id) ?? [];
    list.push(item);
    itemsByChecklist.set(item.checklist_id, list);
  }

  const checklists: ChecklistView[] = (checklistRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    venueId: row.venue_id,
    venueName: row.venues?.name ?? 'All venues',
    recurrence: row.recurrence,
    items: (itemsByChecklist.get(row.id) ?? []).map((item) => ({
      id: item.id,
      title: item.title,
      instructions: item.instructions,
    })),
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/checklists" />
        {canOpenConsolePage(context.actor, '/console/tasks') && (
  <Link href="/console/tasks" style={{ color: 'var(--color-accent)' }}>
    My tasks
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Checklists</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Named sets of tasks for a venue. A daily checklist gives staff a fresh list each
          day; the previous days&apos; records are kept.
        </p>
      </header>

      <ChecklistsManager checklists={checklists} venues={venueRows ?? []} />

      <RelatedLinks current="/console/checklists" />
    </main>
  );
}
