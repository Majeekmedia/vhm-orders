/**
 * Shift actions (FR-044).
 *
 * A shift assigns staff to a venue for a period. Only staff on an active shift appear
 * in the station board's assignment list. Guard: `staff.manage`.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { validateShift } from '@/lib/tasks';

export interface ShiftActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

export async function createShiftAction(
  _previous: ShiftActionState,
  formData: FormData,
): Promise<ShiftActionState> {
  const context = await getConsoleContext();
  if (!context) return { status: 'error', message: 'Not signed in.', fieldErrors: {} };
  if (!allows(context.actor, 'staff.manage')) {
    return { status: 'error', message: 'Your role does not include staff.manage.', fieldErrors: {} };
  }

  const validation = validateShift({
    venueId: String(formData.get('venueId') ?? ''),
    staffId: String(formData.get('staffId') ?? ''),
    startsAt: String(formData.get('startsAt') ?? ''),
    endsAt: String(formData.get('endsAt') ?? ''),
  });
  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const venueId = String(formData.get('venueId') ?? '').trim();
  const staffId = String(formData.get('staffId') ?? '').trim();
  const supabase = getServiceClient();

  // Both the venue and the staff member must belong to this business.
  const [{ data: venue }, { data: member }] = await Promise.all([
    supabase.from('venues').select('id').eq('id', venueId).eq('business_id', context.business.id).maybeSingle<{ id: string }>(),
    supabase.from('business_members').select('id').eq('user_id', staffId).eq('business_id', context.business.id).maybeSingle<{ id: string }>(),
  ]);
  if (!venue || !member) {
    return { status: 'error', message: 'That venue or staff member does not belong to this business.', fieldErrors: {} };
  }

  const { error } = await supabase.from('shifts').insert({
    business_id: context.business.id,
    venue_id: venueId,
    staff_id: staffId,
    starts_at: new Date(String(formData.get('startsAt'))).toISOString(),
    ends_at: new Date(String(formData.get('endsAt'))).toISOString(),
    created_by: context.actor.userId,
  });

  if (error) {
    console.error('[shifts] create failed', { code: error.code });
    return { status: 'error', message: 'Could not save the shift. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/shifts');
  revalidatePath('/console/orders');
  return { status: 'ok', message: 'Shift saved.', fieldErrors: {} };
}

export async function deleteShiftAction(formData: FormData): Promise<void> {
  const context = await getConsoleContext();
  if (!context) return;
  if (!allows(context.actor, 'staff.manage')) return;
  const id = String(formData.get('shiftId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const supabase = getServiceClient();
  await supabase.from('shifts').delete().eq('id', id).eq('business_id', context.business.id);
  revalidatePath('/console/shifts');
}
