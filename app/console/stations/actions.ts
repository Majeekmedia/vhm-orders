/**
 * Preparation stations (client decision 2026-12-24).
 *
 * A station is where an order line is prepared — Bar, Kitchen, Hotel Kitchen. The owner
 * adds, renames and removes them here, and assigns staff to a station so the board shows
 * each person only their station's tickets (a bartender sees bar orders, a cook sees
 * food orders).
 *
 * Guard: `station.manage`. Deliberately separate from `staff.manage` — a shift lead may
 * onboard people without being able to redesign how orders are routed.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';

export interface StationActionState {
  readonly status: 'idle' | 'saved' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

async function guard(): Promise<
  | { ok: true; businessId: string }
  | { ok: false; state: StationActionState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return { ok: false, state: { status: 'error', message: 'Not signed in.', fieldErrors: {} } };
  }
  if (!allows(context.actor, 'station.manage')) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to manage stations.',
        fieldErrors: {},
      },
    };
  }
  return { ok: true, businessId: context.business.id };
}

/** Turn a station name into a slug segment: "Hot Line" -> "hot-line". */
function slugFromName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export async function createStationAction(
  _previous: StationActionState,
  formData: FormData,
): Promise<StationActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const name = String(formData.get('name') ?? '').trim();
  if (name === '') {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: { name: 'A station name is required.' } };
  }
  if (name.length > 60) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: { name: 'Station name must be 60 characters or fewer.' } };
  }

  const slug = slugFromName(name);
  if (slug === '') {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: { name: 'Use letters or numbers in the station name.' } };
  }

  const supabase = getServiceClient();

  const { data: clash } = await supabase
    .from('stations')
    .select('id')
    .eq('business_id', guardResult.businessId)
    .eq('slug', slug)
    .maybeSingle<{ id: string }>();

  if (clash) {
    return {
      status: 'error',
      message: 'Nothing was saved.',
      fieldErrors: { name: 'A station with that name already exists.' },
    };
  }

  const { error } = await supabase.from('stations').insert({
    business_id: guardResult.businessId,
    name,
    slug,
  });

  if (error) {
    console.error('[stations] create failed', { code: error.code });
    return { status: 'error', message: 'Could not add the station. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/stations');
  return { status: 'saved', message: `Added ${name}.`, fieldErrors: {} };
}

export async function renameStationAction(
  _previous: StationActionState,
  formData: FormData,
): Promise<StationActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const stationId = String(formData.get('stationId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(stationId)) {
    return { status: 'error', message: 'Unknown station.', fieldErrors: {} };
  }

  const name = String(formData.get('name') ?? '').trim();
  if (name === '' || name.length > 60) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: { name: 'Enter a station name of 60 characters or fewer.' } };
  }

  const supabase = getServiceClient();
  const { data: station } = await supabase
    .from('stations')
    .select('id, name')
    .eq('id', stationId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!station) {
    return { status: 'error', message: 'That station does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('stations')
    .update({ name })
    .eq('id', station.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[stations] rename failed', { code: error.code });
    return { status: 'error', message: 'Could not rename the station. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/stations');
  return { status: 'saved', message: `Renamed to ${name}.`, fieldErrors: {} };
}

export async function deleteStationAction(
  _previous: StationActionState,
  formData: FormData,
): Promise<StationActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const stationId = String(formData.get('stationId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(stationId)) {
    return { status: 'error', message: 'Unknown station.', fieldErrors: {} };
  }

  const supabase = getServiceClient();
  const { data: station } = await supabase
    .from('stations')
    .select('id, name')
    .eq('id', stationId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!station) {
    return { status: 'error', message: 'That station does not exist.', fieldErrors: {} };
  }

  /*
   * Refuse to delete a station that items still point at: the items would silently lose
   * their routing. The owner must move those items first.
   */
  const { count } = await supabase
    .from('menu_items')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', guardResult.businessId)
    .eq('station_id', station.id);

  if ((count ?? 0) > 0) {
    return {
      status: 'error',
      message: `${count} menu item(s) still use ${station.name}. Move them to another station first.`,
      fieldErrors: {},
    };
  }

  const { error } = await supabase
    .from('stations')
    .delete()
    .eq('id', station.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[stations] delete failed', { code: error.code });
    return { status: 'error', message: 'Could not remove the station. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/stations');
  return { status: 'saved', message: `Removed ${station.name}.`, fieldErrors: {} };
}

/**
 * Assign a staff member to a station (or clear their stations).
 *
 * Replaces the member's station set with the ticked stations. Unticking everything
 * clears their station scope, which limits them to nothing (fail closed) unless their
 * role is business-wide.
 */
export async function setMemberStationsAction(
  _previous: StationActionState,
  formData: FormData,
): Promise<StationActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const memberId = String(formData.get('memberId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) {
    return { status: 'error', message: 'Unknown member.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: member } = await supabase
    .from('business_members')
    .select('id, user_id, display_name')
    .eq('id', memberId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; user_id: string; display_name: string }>();

  if (!member) {
    return { status: 'error', message: 'That member does not exist.', fieldErrors: {} };
  }

  const submitted = formData
    .getAll('stationIds')
    .map((value) => String(value))
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

  let validIds: string[] = [];
  if (submitted.length > 0) {
    const { data: stationRows } = await supabase
      .from('stations')
      .select('id')
      .eq('business_id', guardResult.businessId)
      .in('id', submitted);
    validIds = (stationRows ?? []).map((row) => row.id as string);
  }

  const { error: deleteError } = await supabase
    .from('member_stations')
    .delete()
    .eq('business_id', guardResult.businessId)
    .eq('user_id', member.user_id);

  if (deleteError) {
    console.error('[stations] member station clear failed', { code: deleteError.code });
    return { status: 'error', message: 'Could not save the assignment. Please try again.', fieldErrors: {} };
  }

  if (validIds.length > 0) {
    const { error: insertError } = await supabase.from('member_stations').insert(
      validIds.map((stationId) => ({
        business_id: guardResult.businessId,
        user_id: member.user_id,
        station_id: stationId,
      })),
    );
    if (insertError) {
      console.error('[stations] member station insert failed', { code: insertError.code });
      return { status: 'error', message: 'Could not save the assignment. Please try again.', fieldErrors: {} };
    }
  }

  revalidatePath('/console/stations');
  revalidatePath('/console/staff');
  return {
    status: 'saved',
    message:
      validIds.length === 0
        ? `${member.display_name || 'That member'} has no station assigned.`
        : `${member.display_name || 'That member'} now works ${validIds.length} station(s).`,
    fieldErrors: {},
  };
}
