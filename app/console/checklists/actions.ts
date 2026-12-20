/**
 * Checklist manage actions (FR-045) — create a checklist (named, venue-scoped,
 * daily or once) and add items to it. Guard: `checklist.manage`.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { validateChecklist, validateTaskTitle } from '@/lib/tasks';

export interface ChecklistActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

async function guard(): Promise<
  { ok: true; businessId: string } | { ok: false; state: ChecklistActionState }
> {
  const context = await getConsoleContext();
  if (!context) return { ok: false, state: { status: 'error', message: 'Not signed in.', fieldErrors: {} } };
  if (!allows(context.actor, 'checklist.manage')) {
    return {
      ok: false,
      state: { status: 'error', message: 'Your role does not include checklist.manage.', fieldErrors: {} },
    };
  }
  return { ok: true, businessId: context.business.id };
}

export async function createChecklistAction(
  _previous: ChecklistActionState,
  formData: FormData,
): Promise<ChecklistActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const validation = validateChecklist({
    name: String(formData.get('name') ?? ''),
    recurrence: String(formData.get('recurrence') ?? 'daily'),
  });
  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const venueRaw = String(formData.get('venueId') ?? '').trim();
  const supabase = getServiceClient();

  let venueId: string | null = null;
  if (venueRaw !== '') {
    if (!/^[0-9a-f-]{36}$/i.test(venueRaw)) {
      return { status: 'error', message: 'Choose a venue.', fieldErrors: { venueId: 'Choose a venue.' } };
    }
    const { data: venue } = await supabase
      .from('venues')
      .select('id')
      .eq('id', venueRaw)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string }>();
    if (!venue) {
      return { status: 'error', message: 'That venue does not belong to this business.', fieldErrors: {} };
    }
    venueId = venue.id;
  }

  const { error } = await supabase.from('checklists').insert({
    business_id: guardResult.businessId,
    venue_id: venueId,
    name: String(formData.get('name') ?? '').trim(),
    recurrence: String(formData.get('recurrence') ?? 'daily'),
  });

  if (error) {
    console.error('[checklists] create failed', { code: error.code });
    return { status: 'error', message: 'Could not create the checklist. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/checklists');
  return { status: 'ok', message: 'Checklist created.', fieldErrors: {} };
}

export async function addChecklistItemAction(
  _previous: ChecklistActionState,
  formData: FormData,
): Promise<ChecklistActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const checklistId = String(formData.get('checklistId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(checklistId)) {
    return { status: 'error', message: 'Unknown checklist.', fieldErrors: {} };
  }

  const title = String(formData.get('title') ?? '');
  const instructions = String(formData.get('instructions') ?? '').trim();
  const validation = validateTaskTitle(title, instructions === '' ? undefined : instructions);
  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const supabase = getServiceClient();
  const { data: checklist } = await supabase
    .from('checklists')
    .select('id')
    .eq('id', checklistId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string }>();
  if (!checklist) {
    return { status: 'error', message: 'That checklist does not exist.', fieldErrors: {} };
  }

  const { data: last } = await supabase
    .from('checklist_items')
    .select('sort_order')
    .eq('checklist_id', checklistId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const { error } = await supabase.from('checklist_items').insert({
    checklist_id: checklistId,
    title: title.trim(),
    instructions: instructions === '' ? null : instructions,
    sort_order: (last?.sort_order ?? -1) + 1,
  });

  if (error) {
    console.error('[checklists] item insert failed', { code: error.code });
    return { status: 'error', message: 'Could not add the task. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/checklists');
  return { status: 'ok', message: 'Task added.', fieldErrors: {} };
}
