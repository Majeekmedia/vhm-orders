/**
 * Staff task actions (FR-046, FR-047).
 *
 * - FR-046: staff tick checklist tasks; the platform records who and when; a task
 *   already ticked by one staff member cannot be unticked by another.
 * - FR-047: one-off tasks assigned to one staff member with a due time.
 *
 * Guard: `task.complete` for ticking, `task.assign` for creating a one-off task.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { decideTick, localDateFor, validateTaskTitle } from '@/lib/tasks';

export interface TaskActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

/**
 * Tick or untick a checklist item for today (FR-046).
 *
 * The completion is keyed by (item, date) where date is the business-local day. A new
 * day therefore has no completion rows and shows all tasks unticked. `decideTick`
 * enforces "cannot be unticked by another staff member".
 */
export async function tickChecklistItemAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.', fieldErrors: {} };
  if (!allows(context.actor, 'task.complete')) {
    return { status: 'error', message: 'Your role does not include task.complete.', fieldErrors: {} };
  }

  const itemId = String(formData.get('itemId') ?? '').trim();
  const tick = String(formData.get('tick') ?? '') === 'true';
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) {
    return { status: 'error', message: 'Unknown task.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // The item's checklist must belong to this business.
  const { data: item } = await supabase
    .from('checklist_items')
    .select('id, checklist_id, title')
    .eq('id', itemId)
    .maybeSingle<{ id: string; checklist_id: string; title: string }>();
  if (!item) return { status: 'error', message: 'That task does not exist.', fieldErrors: {} };

  const { data: checklist } = await supabase
    .from('checklists')
    .select('business_id')
    .eq('id', item.checklist_id)
    .maybeSingle<{ business_id: string }>();
  if (!checklist || checklist.business_id !== context.business.id) {
    return { status: 'error', message: 'That task does not exist.', fieldErrors: {} };
  }

  // Business-local day, so a 00:30 tick is the new day.
  const { data: business } = await supabase
    .from('businesses')
    .select('timezone')
    .eq('id', context.business.id)
    .maybeSingle<{ timezone: string }>();
  const shiftDate = localDateFor(new Date(), business?.timezone ?? 'Africa/Lagos');

  const { data: existing } = await supabase
    .from('checklist_completions')
    .select('id, checklist_item_id, shift_date, staff_id')
    .eq('checklist_item_id', item.id)
    .eq('shift_date', shiftDate)
    .maybeSingle<{ id: string; checklist_item_id: string; shift_date: string; staff_id: string | null }>();

  const decision = decideTick(
    existing
      ? { checklistItemId: existing.checklist_item_id, shiftDate: existing.shift_date, staffId: existing.staff_id ?? '' }
      : undefined,
    tick,
    context.actor.userId,
  );

  if (decision.kind === 'already_done') {
    return { status: 'ok', message: `${item.title} was already ticked today.`, fieldErrors: {} };
  }
  if (decision.kind === 'not_yours') {
    return { status: 'error', message: 'Only the person who ticked this task can untick it.', fieldErrors: {} };
  }

  if (decision.kind === 'tick') {
    const { data: userRow } = await supabase.auth.admin.getUserById(context.actor.userId);
    const staffName = userRow?.user?.email ?? null;
    const { error } = await supabase.from('checklist_completions').insert({
      business_id: context.business.id,
      checklist_item_id: item.id,
      staff_id: context.actor.userId,
      staff_name: staffName,
      shift_date: shiftDate,
    });
    if (error) {
      // The unique index catches a race: a second tick returns nothing new.
      if (error.code === '23505') {
        return { status: 'ok', message: `${item.title} was already ticked today.`, fieldErrors: {} };
      }
      console.error('[tasks] tick failed', { code: error.code });
      return { status: 'error', message: 'Could not tick the task. Please try again.', fieldErrors: {} };
    }
  } else if (existing) {
    const { error } = await supabase.from('checklist_completions').delete().eq('id', existing.id);
    if (error) {
      console.error('[tasks] untick failed', { code: error.code });
      return { status: 'error', message: 'Could not untick the task. Please try again.', fieldErrors: {} };
    }
  }

  revalidatePath('/console/tasks');
  return { status: 'ok', message: tick ? `${item.title}: done.` : `${item.title}: unticked.`, fieldErrors: {} };
}

/** Create a one-off task assigned to one staff member (FR-047). Guard: `task.assign`. */
export async function createTaskAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.', fieldErrors: {} };
  if (!allows(context.actor, 'task.assign')) {
    return { status: 'error', message: 'Your role does not include task.assign.', fieldErrors: {} };
  }

  const title = String(formData.get('title') ?? '');
  const instructions = String(formData.get('instructions') ?? '').trim();
  const assignedTo = String(formData.get('assignedTo') ?? '').trim();
  const dueAtRaw = String(formData.get('dueAt') ?? '').trim();

  const validation = validateTaskTitle(title, instructions === '' ? undefined : instructions);
  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }
  if (!/^[0-9a-f-]{36}$/i.test(assignedTo)) {
    return { status: 'error', message: 'Choose a staff member.', fieldErrors: { assignedTo: 'Choose a staff member.' } };
  }

  const supabase = getServiceClient();
  const { data: member } = await supabase
    .from('business_members')
    .select('id')
    .eq('user_id', assignedTo)
    .eq('business_id', context.business.id)
    .maybeSingle<{ id: string }>();
  if (!member) {
    return { status: 'error', message: 'That staff member does not belong to this business.', fieldErrors: {} };
  }

  const dueAt = dueAtRaw === '' ? null : new Date(dueAtRaw).toISOString();

  const { error } = await supabase.from('tasks').insert({
    business_id: context.business.id,
    title: title.trim(),
    instructions: instructions === '' ? null : instructions,
    assigned_to: assignedTo,
    due_at: dueAt,
    created_by: context.actor.userId,
  });

  if (error) {
    console.error('[tasks] create failed', { code: error.code });
    return { status: 'error', message: 'Could not save the task. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/tasks');
  return { status: 'ok', message: 'Task assigned.', fieldErrors: {} };
}

/** Mark a one-off task done or open (FR-047). */
export async function setTaskStatusAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.', fieldErrors: {} };

  const taskId = String(formData.get('taskId') ?? '').trim();
  const done = String(formData.get('done') ?? '') === 'true';
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return { status: 'error', message: 'Unknown task.', fieldErrors: {} };

  const supabase = getServiceClient();
  const { data: task } = await supabase
    .from('tasks')
    .select('id, assigned_to')
    .eq('id', taskId)
    .eq('business_id', context.business.id)
    .maybeSingle<{ id: string; assigned_to: string }>();
  if (!task) return { status: 'error', message: 'That task does not exist.', fieldErrors: {} };

  // Only the assignee (or a role that can assign) may change its status.
  const isAssignee = task.assigned_to === context.actor.userId;
  if (!isAssignee && !allows(context.actor, 'task.assign')) {
    return { status: 'error', message: 'That task is not yours.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('tasks')
    .update({
      status: done ? 'done' : 'open',
      completed_at: done ? new Date().toISOString() : null,
      completed_by: done ? context.actor.userId : null,
    })
    .eq('id', task.id)
    .eq('business_id', context.business.id);

  if (error) {
    console.error('[tasks] status failed', { code: error.code });
    return { status: 'error', message: 'Could not update the task. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/tasks');
  return { status: 'ok', message: done ? 'Task marked done.' : 'Task reopened.', fieldErrors: {} };
}
