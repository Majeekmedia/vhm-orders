/**
 * Add-on group management: create groups, add options, attach to dishes.
 *
 * ## The model this exposes
 *
 * An **add-on group** is a reusable list of options ("Make it a feast"). A **dish** may
 * have several groups attached. A group may be attached to many dishes — editing it once
 * updates everywhere (FR-012).
 *
 * So "extra beef" is one option, defined once, and appears only under the dishes whose
 * group is attached. A drink has no groups attached and therefore shows no extras, which
 * is why a can of Coke does not offer salad.
 *
 * ## Why attach/detach rather than copy
 *
 * Copying the options onto each dish would mean changing the price of extra beef in six
 * places and getting it wrong in one. The join table is what makes "extra beef is ₦1,500
 * everywhere" true by construction rather than by discipline.
 *
 * ## Permissions
 *
 * `menu.edit` for structural changes (create a group, add an option, attach to a dish),
 * because these edit the catalogue. `stock.adjust` alone is enough to switch an existing
 * option off — that is running out of food, not editing the menu.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { parseNairaToKobo } from '@/lib/naira';
import { canEditItemInScope, menuEditScopeFor } from '@/lib/station-scope';

export interface AddOnState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

async function guard(): Promise<
  | { ok: true; businessId: string; slug: string; scope: ReturnType<typeof menuEditScopeFor> }
  | { ok: false; state: AddOnState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return { ok: false, state: { status: 'error', message: 'Not signed in.', fieldErrors: {} } };
  }
  const scope = menuEditScopeFor(context.actor);
  if (!allows(context.actor, 'menu.edit') && scope.kind !== 'stations') {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to edit the menu.',
        fieldErrors: {},
      },
    };
  }
  return { ok: true, businessId: context.business.id, slug: context.business.slug, scope };
}

function revalidateAddOns() {
  revalidatePath('/console/extras');
  revalidatePath('/console/menu');
}

// ── Create a group ────────────────────────────────────────────────────────

export async function createAddOnGroupAction(
  _previous: AddOnState,
  formData: FormData,
): Promise<AddOnState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const name = String(formData.get('name') ?? '').trim();
  const minSelectRaw = String(formData.get('minSelect') ?? '0').trim();
  const maxSelectRaw = String(formData.get('maxSelect') ?? '0').trim();
  const isRequired = String(formData.get('isRequired') ?? '') === 'true';

  const errors: Record<string, string> = {};

  if (name.length === 0) errors['name'] = 'A group name is required.';
  else if (name.length > 80) errors['name'] = 'Name must be 80 characters or fewer.';

  const minSelect = Number(minSelectRaw === '' ? '0' : minSelectRaw);
  const maxSelect = Number(maxSelectRaw === '' ? '0' : maxSelectRaw);

  if (!Number.isInteger(minSelect) || minSelect < 0) {
    errors['minSelect'] = 'Minimum must be 0 or more.';
  }
  if (!Number.isInteger(maxSelect) || maxSelect < 0) {
    errors['maxSelect'] = 'Maximum must be 0 or more (0 means no limit).';
  }
  if (maxSelect > 0 && maxSelect < minSelect) {
    errors['maxSelect'] = 'Maximum cannot be less than the minimum.';
  }
  if (isRequired && minSelect < 1) {
    // A required group allowing zero choices can never be satisfied — the database
    // refuses it too, but a readable message is better than a constraint violation.
    errors['minSelect'] = 'A required group must allow at least one choice.';
  }

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was created.', fieldErrors: errors };
  }

  const supabase = getServiceClient();

  const { data: clash } = await supabase
    .from('modifier_groups')
    .select('id')
    .eq('business_id', guardResult.businessId)
    .ilike('name', name)
    .maybeSingle<{ id: string }>();

  if (clash) {
    return {
      status: 'error',
      message: 'An add-on group with that name already exists.',
      fieldErrors: { name: 'Choose a different name.' },
    };
  }

  const { error } = await supabase.from('modifier_groups').insert({
    business_id: guardResult.businessId,
    name,
    min_select: minSelect,
    max_select: maxSelect,
    is_required: isRequired,
    sort_order: 20,
  });

  if (error) {
    console.error('[addons] group create failed', { code: error.code });
    return { status: 'error', message: 'Could not create the group. Please try again.', fieldErrors: {} };
  }

  revalidateAddOns();
  return { status: 'ok', message: `Created “${name}”. Now add its options.`, fieldErrors: {} };
}

// ── Add an option to a group ──────────────────────────────────────────────

export async function addOptionAction(
  _previous: AddOnState,
  formData: FormData,
): Promise<AddOnState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const groupId = String(formData.get('groupId') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const priceRaw = String(formData.get('priceNaira') ?? '');
  const limitRaw = String(formData.get('maxQuantity') ?? '0').trim();

  if (!/^[0-9a-f-]{36}$/i.test(groupId)) {
    return { status: 'error', message: 'Unknown group.', fieldErrors: {} };
  }

  const errors: Record<string, string> = {};

  if (name.length === 0) errors['name'] = 'An option name is required.';
  else if (name.length > 80) errors['name'] = 'Name must be 80 characters or fewer.';

  const priceKobo = parseNairaToKobo(priceRaw);
  if (priceKobo === null) {
    errors['priceNaira'] = 'Enter a price in naira, such as 1500 or 1500.50.';
  }

  const limit = Number(limitRaw === '' ? '0' : limitRaw);
  if (!Number.isInteger(limit) || limit < 0 || limit > 999) {
    errors['maxQuantity'] = 'Enter 0 for no limit, or a whole number up to 999.';
  }

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was added.', fieldErrors: errors };
  }

  const supabase = getServiceClient();

  // The group must belong to this business; a forged id matches nothing.
  const { data: group } = await supabase
    .from('modifier_groups')
    .select('id, name')
    .eq('id', groupId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!group) {
    return { status: 'error', message: 'That group does not exist.', fieldErrors: {} };
  }

  const { data: existing } = await supabase
    .from('modifiers')
    .select('sort_order')
    .eq('group_id', groupId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const { error } = await supabase.from('modifiers').insert({
    group_id: groupId,
    name,
    price_delta_kobo: priceKobo,
    // 0 is unlimited, which is the default the client asked for.
    max_quantity: limit,
    sort_order: (existing?.sort_order ?? -1) + 1,
    is_active: true,
  });

  if (error) {
    console.error('[addons] option create failed', { code: error.code });
    return { status: 'error', message: 'Could not add that option. Please try again.', fieldErrors: {} };
  }

  revalidateAddOns();
  return { status: 'ok', message: `Added “${name}” to ${group.name}.`, fieldErrors: {} };
}

// ── Attach / detach a group to a dish ────────────────────────────────────

export async function toggleGroupOnItemAction(
  _previous: AddOnState,
  formData: FormData,
): Promise<AddOnState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '');
  const groupId = String(formData.get('groupId') ?? '');
  const attach = String(formData.get('attach') ?? '') === 'true';

  if (!/^[0-9a-f-]{36}$/i.test(itemId) || !/^[0-9a-f-]{36}$/i.test(groupId)) {
    return { status: 'error', message: 'Unknown dish or group.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  /*
   * Both sides must belong to this business. The database trigger on
   * `item_modifier_groups` enforces the same thing, but checking here turns a constraint
   * violation into a sentence and, more importantly, means the check does not depend on
   * the trigger surviving a future migration.
   */
  const [{ data: item }, { data: group }] = await Promise.all([
    supabase
      .from('menu_items')
      .select('id, name, station_id')
      .eq('id', itemId)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string; name: string; station_id: string | null }>(),
    supabase
      .from('modifier_groups')
      .select('id, name')
      .eq('id', groupId)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string; name: string }>(),
  ]);

  if (!item || !group) {
    return { status: 'error', message: 'That dish or group does not exist.', fieldErrors: {} };
  }

  if (!canEditItemInScope(guardResult.scope, item.station_id)) {
    return {
      status: 'error',
      message: `“${item.name}” is not made at your station, so you cannot change its add-ons.`,
      fieldErrors: {},
    };
  }

  if (attach) {
    const { error } = await supabase
      .from('item_modifier_groups')
      .insert({ item_id: item.id, group_id: group.id });

    // Already attached is a no-op, not a failure.
    if (error && error.code !== '23505') {
      console.error('[addons] attach failed', { code: error.code });
      return { status: 'error', message: 'Could not attach that group.', fieldErrors: {} };
    }

    revalidateAddOns();
    return { status: 'ok', message: `${group.name} added to ${item.name}.`, fieldErrors: {} };
  }

  const { error } = await supabase
    .from('item_modifier_groups')
    .delete()
    .eq('item_id', item.id)
    .eq('group_id', group.id);

  if (error) {
    console.error('[addons] detach failed', { code: error.code });
    return { status: 'error', message: 'Could not remove that group.', fieldErrors: {} };
  }

  revalidateAddOns();
  return {
    status: 'ok',
    message: `${group.name} removed from ${item.name}. Its options no longer appear there.`,
    fieldErrors: {},
  };
}

// ── Delete an option ──────────────────────────────────────────────────────

export async function deleteOptionAction(
  _previous: AddOnState,
  formData: FormData,
): Promise<AddOnState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const modifierId = String(formData.get('modifierId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(modifierId)) {
    return { status: 'error', message: 'Unknown option.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: row } = await supabase
    .from('modifiers')
    .select('id, name, modifier_groups!inner ( business_id )')
    .eq('id', modifierId)
    .maybeSingle<{ id: string; name: string; modifier_groups: { business_id: string } }>();

  if (!row || row.modifier_groups.business_id !== guardResult.businessId) {
    return { status: 'error', message: 'That option does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase.from('modifiers').delete().eq('id', row.id);

  if (error) {
    console.error('[addons] delete failed', { code: error.code });
    return { status: 'error', message: 'Could not delete that option.', fieldErrors: {} };
  }

  revalidateAddOns();
  return {
    status: 'ok',
    message: `Deleted “${row.name}”. Past orders keep their own record of it.`,
    fieldErrors: {},
  };
}
