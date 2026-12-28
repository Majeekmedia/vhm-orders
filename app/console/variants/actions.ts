/**
 * Variant management server actions (FR-011).
 *
 * FR-011: "An item may have one variant group with exactly one required selection
 * (e.g. Full / Half)". This is the console UI to create those options. The catalogue
 * resolver (`lib/catalogue.ts`) and the customer menu already price and require them;
 * this adds the missing manager screen, which is what the gap audit called out as
 * "a manager cannot add Full / Half today".
 *
 * ## Why the item's business is re-checked here
 *
 * A server action is a public endpoint. The console page guard protects rendering,
 * not the action: the action re-derives the business from `getConsoleContext()` and
 * scopes every write with `.eq('business_id', ...)`, so a forged item id from another
 * tenant matches nothing.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { validateVariantInput, parseVariantDeltaToKobo, nextDefaultAfterDelete } from '@/lib/variants';
import { canEditItemInScope, menuEditScopeFor } from '@/lib/station-scope';

export interface VariantActionState {
  readonly status: 'idle' | 'saved' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

async function guard(): Promise<
  | { ok: true; businessId: string; slug: string; scope: ReturnType<typeof menuEditScopeFor> }
  | { ok: false; state: VariantActionState }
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

function revalidate(slug: string) {
  revalidatePath('/console/variants');
  revalidatePath('/console/menu');
  revalidatePath(`/${slug}`);
}

/** Load the item (scoped to this business) plus its existing variant names. */
async function loadItemAndVariants(
  itemId: string,
  businessId: string,
): Promise<{
  item: { id: string; name: string; stationId: string | null } | null;
  variants: { id: string; name: string; is_default: boolean; sort_order: number }[];
}> {
  const supabase = getServiceClient();

  const { data: item } = await supabase
    .from('menu_items')
    .select('id, name, station_id')
    .eq('id', itemId)
    .eq('business_id', businessId)
    .maybeSingle<{ id: string; name: string; station_id: string | null }>();

  if (!item) return { item: null, variants: [] };

  const { data: variants } = await supabase
    .from('menu_variants')
    .select('id, name, is_default, sort_order')
    .eq('item_id', item.id)
    .order('sort_order')
    .returns<{ id: string; name: string; is_default: boolean; sort_order: number }[]>();

  return {
    item: { id: item.id, name: item.name, stationId: item.station_id },
    variants: variants ?? [],
  };
}

/** Refuse a variant change on an item that is outside this editor's station scope. */
function scopeRefusal(
  scope: ReturnType<typeof menuEditScopeFor>,
  item: { stationId: string | null; name: string },
): VariantActionState | null {
  if (canEditItemInScope(scope, item.stationId)) return null;
  return {
    status: 'error',
    message: `“${item.name}” is not made at your station, so you cannot change its options.`,
    fieldErrors: {},
  };
}

/** Add a variant to an item (FR-011). */
export async function createVariantAction(
  _previous: VariantActionState,
  formData: FormData,
): Promise<VariantActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) {
    return { status: 'error', message: 'Unknown item.', fieldErrors: {} };
  }

  const { item, variants } = await loadItemAndVariants(itemId, guardResult.businessId);
  if (!item) {
    return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  }
  const refused = scopeRefusal(guardResult.scope, item);
  if (refused !== null) return refused;

  const delta = parseVariantDeltaToKobo(String(formData.get('priceDeltaNaira') ?? ''));
  const validation = validateVariantInput({
    name: String(formData.get('name') ?? ''),
    priceDeltaKobo: delta,
    siblingNames: variants.map((variant) => variant.name),
  });
  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const supabase = getServiceClient();
  const name = String(formData.get('name') ?? '').trim();
  // The first variant added to an item becomes its default so the detail sheet has a
  // pre-selection; a later one does not steal the default.
  const isFirst = variants.length === 0;

  const { error } = await supabase.from('menu_variants').insert({
    item_id: item.id,
    name,
    price_delta_kobo: delta!,
    is_default: isFirst,
    sort_order: (variants[variants.length - 1]?.sort_order ?? -1) + 1,
  });

  if (error) {
    console.error('[variants] create failed', { code: error.code });
    return { status: 'error', message: 'Could not add the variant. Please try again.', fieldErrors: {} };
  }

  revalidate(guardResult.slug);
  return { status: 'saved', message: `Added “${name}” to ${item.name}.`, fieldErrors: {} };
}

/**
 * Delete a variant.
 *
 * If it was the default, promote the next by sort order (the partial unique index
 * allows one default per item and the UI pre-selects it). `nextDefaultAfterDelete` is
 * pure and unit-tested so the rule is not buried in this action.
 */
export async function deleteVariantAction(
  _previous: VariantActionState,
  formData: FormData,
): Promise<VariantActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const variantId = String(formData.get('variantId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(variantId)) {
    return { status: 'error', message: 'Unknown variant.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // Find the variant and prove its item belongs to this business.
  const { data: variant } = await supabase
    .from('menu_variants')
    .select('id, item_id, name, is_default, sort_order')
    .eq('id', variantId)
    .maybeSingle<{ id: string; item_id: string; name: string; is_default: boolean; sort_order: number }>();

  if (!variant) return { status: 'error', message: 'That variant does not exist.', fieldErrors: {} };

  const { item, variants } = await loadItemAndVariants(variant.item_id, guardResult.businessId);
  if (!item) return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  const refused = scopeRefusal(guardResult.scope, item);
  if (refused !== null) return refused;

  const { error } = await supabase
    .from('menu_variants')
    .delete()
    .eq('id', variant.id)
    .eq('item_id', item.id);

  if (error) {
    console.error('[variants] delete failed', { code: error.code });
    return { status: 'error', message: 'Could not remove the variant. Please try again.', fieldErrors: {} };
  }

  const remaining = variants.filter((row) => row.id !== variant.id);
  const nextDefault = nextDefaultAfterDelete(
    remaining.map((row) => ({ id: row.id, isDefault: row.is_default, sortOrder: row.sort_order })),
  );

  if (nextDefault !== null) {
    // Set the new default only if it is not already the default (cheap, idempotent).
    const target = remaining.find((row) => row.id === nextDefault);
    if (target && !target.is_default) {
      const { error: defaultError } = await supabase
        .from('menu_variants')
        .update({ is_default: true })
        .eq('id', nextDefault)
        .eq('item_id', item.id);
      if (defaultError) {
        console.error('[variants] default promotion failed', { code: defaultError.code });
      }
    }
  }

  revalidate(guardResult.slug);
  return { status: 'saved', message: `Removed “${variant.name}” from ${item.name}.`, fieldErrors: {} };
}

/** Make a variant the default for its item. */
export async function setDefaultVariantAction(
  _previous: VariantActionState,
  formData: FormData,
): Promise<VariantActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const variantId = String(formData.get('variantId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(variantId)) {
    return { status: 'error', message: 'Unknown variant.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: variant } = await supabase
    .from('menu_variants')
    .select('id, item_id, name')
    .eq('id', variantId)
    .maybeSingle<{ id: string; item_id: string; name: string }>();

  if (!variant) return { status: 'error', message: 'That variant does not exist.', fieldErrors: {} };

  const { item, variants } = await loadItemAndVariants(variant.item_id, guardResult.businessId);
  if (!item) return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  const refused = scopeRefusal(guardResult.scope, item);
  if (refused !== null) return refused;

  /*
   * A partial unique index allows only one default per item. Demote the current
   * default first, then promote the chosen one — two statements so the index never
   * sees two defaults at once.
   */
  const currentDefault = variants.find((row) => row.is_default && row.id !== variant.id);
  if (currentDefault) {
    const { error: demoteError } = await supabase
      .from('menu_variants')
      .update({ is_default: false })
      .eq('id', currentDefault.id)
      .eq('item_id', item.id);
    if (demoteError) {
      console.error('[variants] demote failed', { code: demoteError.code });
      return { status: 'error', message: 'Could not change the default. Please try again.', fieldErrors: {} };
    }
  }

  const { error: promoteError } = await supabase
    .from('menu_variants')
    .update({ is_default: true })
    .eq('id', variant.id)
    .eq('item_id', item.id);

  if (promoteError) {
    console.error('[variants] promote failed', { code: promoteError.code });
    return { status: 'error', message: 'Could not change the default. Please try again.', fieldErrors: {} };
  }

  revalidate(guardResult.slug);
  return { status: 'saved', message: `${variant.name} is now the default for ${item.name}.`, fieldErrors: {} };
}

/**
 * Rename a variant, or change its price delta (FR-011).
 *
 * The same rules as creating one: the name cannot clash with a sibling (excluding
 * itself, or a rename would always collide with the name it is replacing), and the
 * delta goes through the exact naira parser.
 */
export async function updateVariantAction(
  _previous: VariantActionState,
  formData: FormData,
): Promise<VariantActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const variantId = String(formData.get('variantId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(variantId)) {
    return { status: 'error', message: 'Unknown variant.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: variant } = await supabase
    .from('menu_variants')
    .select('id, item_id')
    .eq('id', variantId)
    .maybeSingle<{ id: string; item_id: string }>();

  if (!variant) {
    return { status: 'error', message: 'That variant does not exist.', fieldErrors: {} };
  }

  const { item, variants } = await loadItemAndVariants(variant.item_id, guardResult.businessId);
  if (!item) {
    return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  }
  const refused = scopeRefusal(guardResult.scope, item);
  if (refused !== null) return refused;

  const delta = parseVariantDeltaToKobo(String(formData.get('priceDeltaNaira') ?? ''));
  const validation = validateVariantInput({
    name: String(formData.get('name') ?? ''),
    priceDeltaKobo: delta,
    siblingNames: variants.filter((row) => row.id !== variant.id).map((row) => row.name),
  });
  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const name = String(formData.get('name') ?? '').trim();
  const { error } = await supabase
    .from('menu_variants')
    .update({ name, price_delta_kobo: delta! })
    .eq('id', variant.id)
    .eq('item_id', item.id);

  if (error) {
    console.error('[variants] update failed', { code: error.code });
    return { status: 'error', message: 'Could not save the variant. Please try again.', fieldErrors: {} };
  }

  revalidate(guardResult.slug);
  return { status: 'saved', message: `Saved “${name}”.`, fieldErrors: {} };
}
