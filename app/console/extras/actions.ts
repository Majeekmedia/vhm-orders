/**
 * Extras management (FR-011 availability, client request 2026-12-13).
 *
 * The client asked for this in one sentence, and it is the right model:
 *
 * > "if any of them is not available it can be turned off and if turned off it shouldn't
 * > display as part of the addon options for that main dish item"
 *
 * ## Why this is an availability flag, not a delete
 *
 * "Sold out of turkey" is temporary. Deleting the option would lose its price, its
 * position in the list, and its history in past orders. Turning it off keeps all three:
 * the option stops appearing for customers, and turning it back on restores it exactly
 * as it was.
 *
 * ## Why it is safe to hide it
 *
 * Hiding is not the only protection. `resolveLinePrice` already refuses an inactive
 * modifier server-side, so an old browser tab or a crafted request cannot order a
 * switched-off extra. The UI hiding it is the courtesy; the server refusing it is the
 * guarantee.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';

export interface ExtrasActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
}

/**
 * Guard for extras changes.
 *
 * Accepts either `stock.adjust` (the inventory permission) or `menu.edit` (the catalogue
 * permission). An extra is both a menu entry and a stock item, and a kitchen lead with
 * only stock rights must still be able to mark turkey as finished.
 */
async function guard(): Promise<
  | { ok: true; businessId: string }
  | { ok: false; state: ExtrasActionState }
> {
  const context = await getConsoleContext();
  if (!context) return { ok: false, state: { status: 'error', message: 'Not signed in.' } };

  const canAdjust = allows(context.actor, 'stock.adjust');
  const canEditMenu = allows(context.actor, 'menu.edit');

  if (!canAdjust && !canEditMenu) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to change what is available.',
      },
    };
  }

  return { ok: true, businessId: context.business.id };
}

/** Turn one extra on or off for customers. */
export async function toggleModifierAction(
  _previous: ExtrasActionState,
  formData: FormData,
): Promise<ExtrasActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const modifierId = String(formData.get('modifierId') ?? '');
  const makeActive = String(formData.get('active') ?? '') === 'true';

  if (!/^[0-9a-f-]{36}$/i.test(modifierId)) {
    return { status: 'error', message: 'Unknown option.' };
  }

  const supabase = getServiceClient();

  /*
   * Resolve the option through its group so the business is verified.
   *
   * `modifiers` has no business_id of its own — it reaches one through
   * `modifier_groups`. Doing that join here is what stops a forged id from another
   * tenant being toggled.
   */
  const { data: row } = await supabase
    .from('modifiers')
    .select('id, name, group_id, modifier_groups!inner ( business_id )')
    .eq('id', modifierId)
    .maybeSingle<{
      id: string;
      name: string;
      group_id: string;
      modifier_groups: { business_id: string };
    }>();

  if (!row || row.modifier_groups.business_id !== guardResult.businessId) {
    return { status: 'error', message: 'That option does not exist.' };
  }

  const { error } = await supabase
    .from('modifiers')
    .update({ is_active: makeActive })
    .eq('id', row.id);

  if (error) {
    console.error('[extras] toggle failed', { code: error.code });
    return { status: 'error', message: 'Could not update that option. Please try again.' };
  }

  revalidatePath('/console/extras');
  revalidatePath('/console/menu');
  return {
    status: 'ok',
    message: makeActive
      ? `${row.name} is available again.`
      : `${row.name} is turned off — customers will not see it.`,
  };
}

/**
 * Change the quantity allowance for one extra.
 *
 * `0` means unlimited, which is the default and what the client asked for. A positive
 * number is a deliberate limit, kept because a business may have a genuine reason
 * ("only two turkey portions left today").
 */
export async function setModifierLimitAction(
  _previous: ExtrasActionState,
  formData: FormData,
): Promise<ExtrasActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const modifierId = String(formData.get('modifierId') ?? '');
  const raw = String(formData.get('maxQuantity') ?? '').trim();

  if (!/^[0-9a-f-]{36}$/i.test(modifierId)) {
    return { status: 'error', message: 'Unknown option.' };
  }

  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 0 || limit > 999) {
    return {
      status: 'error',
      message: 'Enter 0 for unlimited, or a whole number up to 999.',
    };
  }

  const supabase = getServiceClient();

  const { data: row } = await supabase
    .from('modifiers')
    .select('id, name, modifier_groups!inner ( business_id )')
    .eq('id', modifierId)
    .maybeSingle<{ id: string; name: string; modifier_groups: { business_id: string } }>();

  if (!row || row.modifier_groups.business_id !== guardResult.businessId) {
    return { status: 'error', message: 'That option does not exist.' };
  }

  const { error } = await supabase
    .from('modifiers')
    .update({ max_quantity: limit })
    .eq('id', row.id);

  if (error) {
    console.error('[extras] limit update failed', { code: error.code });
    return { status: 'error', message: 'Could not save that limit. Please try again.' };
  }

  revalidatePath('/console/extras');
  return {
    status: 'ok',
    message:
      limit === 0
        ? `${row.name}: unlimited again.`
        : `${row.name}: up to ${limit} per order.`,
  };
}
