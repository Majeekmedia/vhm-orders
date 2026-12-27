/**
 * Staff tasks page (FR-046, FR-047). Guard: `task.complete` (all staff roles hold it).
 *
 * Loads:
 *   - today's checklist state for the active checklists relevant to this staff member
 *     (their assigned venues, or all venues if the role is business-wide), and
 *   - the one-off tasks assigned to this user.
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
import { checklistDayState, localDateFor } from '@/lib/tasks';
import {
  TasksManager,
  type ChecklistDayView,
  type OneOffTaskView,
  type StaffOption,
} from './tasks-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tasks — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface ChecklistRow {
  id: string;
  name: string;
  venue_id: string | null;
  venues: { name: string } | null;
}

interface ItemRow {
  id: string;
  checklist_id: string;
  title: string;
  instructions: string | null;
  sort_order: number;
}

interface CompletionRow {
  checklist_item_id: string;
  staff_id: string | null;
  staff_name: string | null;
  completed_at: string;
}

interface TaskRow {
  id: string;
  title: string;
  instructions: string | null;
  due_at: string | null;
  status: 'open' | 'done';
  assigned_to: string;
}

export default async function TasksPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'task.complete')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const { data: businessRow } = await supabase
    .from('businesses')
    .select('timezone')
    .eq('id', business.id)
    .maybeSingle<{ timezone: string }>();
  const timezone = businessRow?.timezone ?? 'Africa/Lagos';
  const today = localDateFor(new Date(), timezone);

  // Business-wide scope: owner, platform admin, or a role with order.read.all.
  const businessWide = actor.isOwner || actor.isPlatformAdmin || allows(actor, 'order.read.all');

  const [{ data: checklistRows }, { data: itemRows }, { data: completionRows }, { data: taskRows }, { data: memberRows }] =
    await Promise.all([
      supabase
        .from('checklists')
        .select('id, name, venue_id, venues ( name )')
        .eq('business_id', business.id)
        .eq('status', 'active')
        .order('name')
        .returns<ChecklistRow[]>(),
      supabase
        .from('checklist_items')
        .select('id, checklist_id, title, instructions, sort_order')
        .order('sort_order')
        .returns<ItemRow[]>(),
      supabase
        .from('checklist_completions')
        .select('checklist_item_id, staff_id, staff_name, completed_at')
        .eq('business_id', business.id)
        .eq('shift_date', today)
        .returns<CompletionRow[]>(),
      supabase
        .from('tasks')
        .select('id, title, instructions, due_at, status, assigned_to')
        .eq('business_id', business.id)
        .eq('assigned_to', actor.userId)
        .order('due_at', { ascending: true, nullsFirst: false })
        .returns<TaskRow[]>(),
      supabase
        .from('business_members')
        .select('user_id, display_name')
        .eq('business_id', business.id)
        .eq('status', 'active')
        .returns<{ user_id: string; display_name: string }[]>(),
    ]);

  const visibleChecklists = (checklistRows ?? []).filter((row) => {
    if (businessWide) return true;
    // A venue-scoped checklist only shows to staff assigned to that venue.
    if (row.venue_id === null) return true;
    return actor.venueIds.has(row.venue_id);
  });

  const ownChecklistIds = new Set(visibleChecklists.map((row) => row.id));
  const itemsByChecklist = new Map<string, ItemRow[]>();
  for (const item of itemRows ?? []) {
    if (!ownChecklistIds.has(item.checklist_id)) continue;
    const list = itemsByChecklist.get(item.checklist_id) ?? [];
    list.push(item);
    itemsByChecklist.set(item.checklist_id, list);
  }

  const completionsForToday = completionRows ?? [];
  const checklists: ChecklistDayView[] = visibleChecklists.map((row) => {
    const items = itemsByChecklist.get(row.id) ?? [];
    const day = checklistDayState(
      items.map((item) => ({ id: item.id })),
      completionsForToday
        .filter((c) => items.some((item) => item.id === c.checklist_item_id))
        .map((c) => ({
          checklistItemId: c.checklist_item_id,
          shiftDate: today,
          staffId: c.staff_id ?? '',
          staffName: c.staff_name,
          completedAt: c.completed_at,
        })),
    );
    return {
      id: row.id,
      name: row.name,
      venueName: row.venues?.name ?? 'All venues',
      items: items.map((item, index) => ({
        id: item.id,
        title: item.title,
        instructions: item.instructions,
        done: day[index]?.done ?? false,
        staffName: day[index]?.staffName ?? null,
        completedAt: day[index]?.completedAt ?? null,
      })),
    };
  });

  const myTasks: OneOffTaskView[] = (taskRows ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    instructions: row.instructions,
    dueAt: row.due_at,
    status: row.status,
  }));

  const staff: StaffOption[] = (memberRows ?? []).map((row) => ({
    id: row.user_id,
    name: row.display_name !== '' ? row.display_name : row.user_id.slice(0, 8),
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/tasks" />
        {canOpenConsolePage(context.actor, '/console/checklists') && (
          <Link href="/console/checklists" style={{ color: 'var(--color-accent)' }}>
            Manage checklists
          </Link>
        )}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Tasks</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Today&apos;s checklists and any one-off tasks assigned to you ({today}).
        </p>
      </header>

      <TasksManager
        checklists={checklists}
        myTasks={myTasks}
        assignable={allows(actor, 'task.assign')}
        staff={staff}
        currentUserId={actor.userId}
        canOpenChecklists={canOpenConsolePage(context.actor, '/console/checklists')}
      />

      <RelatedLinks current="/console/tasks" />
    </main>
  );
}
