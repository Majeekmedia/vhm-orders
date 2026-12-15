/**
 * Menu management server actions (FR-010 – FR-014, FR-048 – FR-050).
 *
 * Every action follows the console guard order: session → membership → permission.
 * The business id always comes from `getConsoleContext()`, never from the form.
 *
 * ## Why price input is in naira and stored in kobo
 *
 * A manager types `2500` or `2,500`, meaning ₦2,500. The column is `bigint` kobo.
 * The conversion happens here, once, with `parseNairaToKobo` — which rejects
 * anything it cannot convert exactly rather than rounding. A price that silently
 * becomes ₦2,499.99 because of a parsing mistake is a bug the owner discovers from a
 * customer complaint.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { nextAlertMarker } from '@/lib/catalogue';
import { parseNairaToKobo } from '@/lib/naira';
import type { Permission } from '@/lib/permissions';

export interface MenuActionState {
  readonly status: 'idle' | 'saved' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

interface Guarded {
  readonly ok: true;
  readonly businessId: string;
  readonly userId: string;
  readonly slug: string;
}
type GuardResult = Guarded | { readonly ok: false; readonly state: MenuActionState };

/**
 * Shared guard. `menu.edit` for catalogue changes, `stock.manage` for stock, because
 * a waiter who may see the menu should not be able to change a price.
 */
async function guard(permission: Permission): Promise<GuardResult> {
  const context = await getConsoleContext();
  if (!context) {
    return {
      ok: false,
      state: { status: 'error', message: 'Not signed in to a business.', fieldErrors: {} },
    };
  }

  if (!allows(context.actor, permission)) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to change the menu.',
        fieldErrors: {},
      },
    };
  }

  return {
    ok: true,
    businessId: context.business.id,
    userId: context.actor.userId,
    slug: context.business.slug,
  };
}

function revalidateMenu(slug: string) {
  // Both the console and the customer menu read the same rows.
  revalidatePath('/console/menu');
  revalidatePath('/console/stock');
  revalidatePath(`/${slug}`);
}

// ── Categories ────────────────────────────────────────────────────────────

export async function createCategoryAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;

  const name = String(formData.get('name') ?? '').trim();
  const parentRaw = String(formData.get('parentId') ?? '').trim();
  const errors: Record<string, string> = {};

  if (name.length === 0) errors['name'] = 'A category name is required.';
  if (name.length > 80) errors['name'] = 'Category name must be 80 characters or fewer.';

  let parentId: string | null = null;
  if (parentRaw !== '') {
    if (!/^[0-9a-f-]{36}$/i.test(parentRaw)) {
      errors['parentId'] = 'Choose a parent category.';
    } else {
      parentId = parentRaw;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: errors };
  }

  const supabase = getServiceClient();

  /*
   * The parent must belong to this business and be top-level. The database trigger
   * enforces both, but checking here turns a constraint violation into a readable
   * message instead of a crash.
   */
  if (parentId !== null) {
    const { data: parent } = await supabase
      .from('menu_categories')
      .select('id, parent_id')
      .eq('id', parentId)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string; parent_id: string | null }>();

    if (!parent) {
      return {
        status: 'error',
        message: 'That parent category does not exist.',
        fieldErrors: { parentId: 'Choose a parent category.' },
      };
    }
    if (parent.parent_id !== null) {
      return {
        status: 'error',
        message: 'Categories can only be nested one level deep.',
        fieldErrors: { parentId: 'Choose a top-level category as the parent.' },
      };
    }
  }

  // Append to the end rather than guessing a sort_order: a new category appearing in
  // the middle of a menu reorders a manager's work without them asking.
  const { data: last } = await supabase
    .from('menu_categories')
    .select('sort_order')
    .eq('business_id', guardResult.businessId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const { error } = await supabase.from('menu_categories').insert({
    business_id: guardResult.businessId,
    name,
    parent_id: parentId,
    sort_order: (last?.sort_order ?? -1) + 1,
  });

  if (error) {
    console.error('[menu] category insert failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not create the category. Please try again.',
      fieldErrors: {},
    };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: `Added “${name}”.`, fieldErrors: {} };
}

export async function toggleCategoryStatusAction(formData: FormData): Promise<void> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return;

  const categoryId = String(formData.get('categoryId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) return;

  const supabase = getServiceClient();
  const { data: category } = await supabase
    .from('menu_categories')
    .select('id, status')
    // Scoped to this business: an id from another tenant matches nothing.
    .eq('id', categoryId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; status: string }>();

  if (!category) return;

  await supabase
    .from('menu_categories')
    .update({ status: category.status === 'active' ? 'hidden' : 'active' })
    .eq('id', category.id)
    .eq('business_id', guardResult.businessId);

  revalidateMenu(guardResult.slug);
}

export async function moveCategoryAction(formData: FormData): Promise<void> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return;

  const categoryId = String(formData.get('categoryId') ?? '');
  const direction = String(formData.get('direction') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) return;
  if (direction !== 'up' && direction !== 'down') return;

  const supabase = getServiceClient();
  const { data: categories } = await supabase
    .from('menu_categories')
    .select('id, sort_order')
    .eq('business_id', guardResult.businessId)
    .order('sort_order')
    .returns<{ id: string; sort_order: number }[]>();

  if (!categories) return;

  const index = categories.findIndex((row) => row.id === categoryId);
  if (index === -1) return;

  const swapWith = direction === 'up' ? index - 1 : index + 1;
  // Silently do nothing at the ends rather than erroring: a disabled-looking button
  // that returns an error on a stale page is worse than a no-op.
  if (swapWith < 0 || swapWith >= categories.length) return;

  const current = categories[index]!;
  const neighbour = categories[swapWith]!;

  await supabase
    .from('menu_categories')
    .update({ sort_order: neighbour.sort_order })
    .eq('id', current.id)
    .eq('business_id', guardResult.businessId);

  await supabase
    .from('menu_categories')
    .update({ sort_order: current.sort_order })
    .eq('id', neighbour.id)
    .eq('business_id', guardResult.businessId);

  /*
   * A duplicate sort_order is possible here if two categories shared one (which can
   * happen after concurrent edits). It is cosmetic — the menu still renders — and a
   * full renumber would be a second write for no visible benefit.
   */

  revalidateMenu(guardResult.slug);
}

// ── Items ─────────────────────────────────────────────────────────────────

export async function createItemAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;

  const errors: Record<string, string> = {};

  const name = String(formData.get('name') ?? '').trim();
  const categoryId = String(formData.get('categoryId') ?? '');
  const priceRaw = String(formData.get('priceNaira') ?? '');
  const description = String(formData.get('description') ?? '').trim();
  const stationId = String(formData.get('stationId') ?? '');

  if (name.length === 0) errors['name'] = 'An item name is required.';
  if (name.length > 120) errors['name'] = 'Item name must be 120 characters or fewer.';
  if (description.length > 1000) errors['description'] = 'Description is too long.';

  const priceKobo = parseNairaToKobo(priceRaw);
  if (priceKobo === null) {
    errors['priceNaira'] = 'Enter a price in naira, such as 2500 or 2500.50.';
  } else if (priceKobo > 1_000_000_000) {
    // ₦10,000,000. Almost certainly kobo typed into a naira field.
    errors['priceNaira'] = 'That price looks too high. Prices are entered in naira.';
  }

  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) {
    errors['categoryId'] = 'Choose a category.';
  }

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: errors };
  }

  const supabase = getServiceClient();

  // The category must belong to this business. The database trigger also enforces
  // this; checking here turns a constraint violation into a readable message.
  const { data: category } = await supabase
    .from('menu_categories')
    .select('id, default_station_id')
    .eq('id', categoryId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; default_station_id: string | null }>();

  if (!category) {
    return {
      status: 'error',
      message: 'That category does not exist.',
      fieldErrors: { categoryId: 'Choose a category.' },
    };
  }

  const { data: last } = await supabase
    .from('menu_items')
    .select('sort_order')
    .eq('business_id', guardResult.businessId)
    .eq('category_id', categoryId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const resolvedStation =
    /^[0-9a-f-]{36}$/i.test(stationId) && stationId !== ''
      ? stationId
      : (category.default_station_id ?? null);

  const { error } = await supabase.from('menu_items').insert({
    business_id: guardResult.businessId,
    category_id: categoryId,
    name,
    description,
    base_price_kobo: priceKobo!,
    station_id: resolvedStation,
    sort_order: (last?.sort_order ?? -1) + 1,
  });

  if (error) {
    console.error('[menu] item insert failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not create the item. Please try again.',
      fieldErrors: {},
    };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: `Added “${name}”.`, fieldErrors: {} };
}

export async function updateItemAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) {
    return { status: 'error', message: 'Unknown item.', fieldErrors: {} };
  }

  const errors: Record<string, string> = {};
  const name = String(formData.get('name') ?? '').trim();
  const priceRaw = String(formData.get('priceNaira') ?? '');
  const description = String(formData.get('description') ?? '').trim();

  if (name.length === 0) errors['name'] = 'An item name is required.';
  const priceKobo = parseNairaToKobo(priceRaw);
  if (priceKobo === null) errors['priceNaira'] = 'Enter a price in naira.';

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: errors };
  }

  const supabase = getServiceClient();
  const { error } = await supabase
    .from('menu_items')
    .update({ name, description, base_price_kobo: priceKobo! })
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] item update failed', { code: error.code });
    return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: 'Saved.', fieldErrors: {} };
}

export async function toggleItemStatusAction(formData: FormData): Promise<void> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return;

  const itemId = String(formData.get('itemId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return;

  const supabase = getServiceClient();
  const { data: item } = await supabase
    .from('menu_items')
    .select('id, status')
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; status: string }>();

  if (!item) return;

  await supabase
    .from('menu_items')
    // Active ↔ hidden. Archived is a deliberate separate act, not a toggle, because
    // it is not reversibly discoverable in the UI.
    .update({ status: item.status === 'active' ? 'hidden' : 'active' })
    .eq('id', item.id)
    .eq('business_id', guardResult.businessId);

  revalidateMenu(guardResult.slug);
}

// ── Stock (FR-048 – FR-050) ───────────────────────────────────────────────

export async function adjustStockAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('stock.adjust');
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '');
  const deltaRaw = String(formData.get('delta') ?? '').trim();
  const reason = String(formData.get('reason') ?? '');
  const note = String(formData.get('note') ?? '').trim();

  const errors: Record<string, string> = {};
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) errors['itemId'] = 'Unknown item.';

  // Signed integer, so a delta of -2 is a wastage and +12 is a delivery.
  const delta = Number(deltaRaw);
  if (!Number.isInteger(delta) || delta === 0) {
    errors['delta'] = 'Enter a whole number of units, positive or negative (not zero).';
  }

  const VALID_REASONS = ['delivery', 'wastage', 'count_correction'];
  if (!VALID_REASONS.includes(reason)) {
    errors['reason'] = 'Choose a reason.';
  }

  if (note.length > 500) errors['note'] = 'Note is too long.';

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was recorded.', fieldErrors: errors };
  }

  const supabase = getServiceClient();
  const { data: item } = await supabase
    .from('menu_items')
    .select('id, name, is_stock_tracked, stock_qty, low_stock_threshold, low_stock_alerted_at')
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{
      id: string;
      name: string;
      is_stock_tracked: boolean;
      stock_qty: number;
      low_stock_threshold: number;
      low_stock_alerted_at: string | null;
    }>();

  if (!item) {
    return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  }

  if (!item.is_stock_tracked) {
    return {
      status: 'error',
      message: 'Turn on stock tracking for this item before adjusting its stock.',
      fieldErrors: {},
    };
  }

  const nextQty = item.stock_qty + delta;
  if (nextQty < 0) {
    // The column refuses this too, but a readable message beats a constraint error.
    return {
      status: 'error',
      message: `That would leave ${item.name} at ${nextQty}. Stock cannot go below zero — record a count correction instead.`,
      fieldErrors: { delta: 'Result would be negative.' },
    };
  }

  // Clear the alert marker when replenished above the threshold, so the next
  // crossing alerts again. Set it when crossing, so one crossing is one alert.
  const marker = nextAlertMarker(
    { stockQty: nextQty, lowStockAlertedAt: item.low_stock_alerted_at },
    { isStockTracked: item.is_stock_tracked, lowStockThreshold: item.low_stock_threshold },
    new Date().toISOString(),
  );

  const update: Record<string, unknown> = { stock_qty: nextQty };
  if (marker !== undefined) update['low_stock_alerted_at'] = marker;

  const { error: updateError } = await supabase
    .from('menu_items')
    .update(update)
    .eq('id', item.id)
    .eq('business_id', guardResult.businessId);

  if (updateError) {
    console.error('[stock] update failed', { code: updateError.code });
    return { status: 'error', message: 'Could not update stock. Please try again.', fieldErrors: {} };
  }

  // The adjustment row is the audit trail (FR-049). Written after the quantity so a
  // failure here leaves correct stock with a missing history line, rather than a
  // history line for a change that did not happen.
  const { error: auditError } = await supabase.from('stock_adjustments').insert({
    business_id: guardResult.businessId,
    item_id: item.id,
    delta,
    reason,
    note,
    actor_id: guardResult.userId,
  });

  if (auditError) {
    console.error('[stock] adjustment record failed', { code: auditError.code });
  }

  revalidateMenu(guardResult.slug);
  return {
    status: 'saved',
    message: `${item.name}: ${item.stock_qty} → ${nextQty}. Recorded.`,
    fieldErrors: {},
  };
}

export async function setStockTrackingAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('stock.adjust');
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '');
  const track = String(formData.get('track') ?? '') === 'true';
  const thresholdRaw = String(formData.get('threshold') ?? '0').trim();

  if (!/^[0-9a-f-]{36}$/i.test(itemId)) {
    return { status: 'error', message: 'Unknown item.', fieldErrors: {} };
  }

  const threshold = Number(thresholdRaw === '' ? '0' : thresholdRaw);
  if (!Number.isInteger(threshold) || threshold < 0) {
    return {
      status: 'error',
      message: 'Threshold must be a whole number of units, zero or more.',
      fieldErrors: { threshold: 'Enter 0 or more.' },
    };
  }

  const supabase = getServiceClient();

  // Turning tracking off must zero the quantity, because the column constraint
  // refuses an untracked item that claims to hold stock.
  const update: Record<string, unknown> = {
    is_stock_tracked: track,
    low_stock_threshold: threshold,
  };
  if (!track) {
    update['stock_qty'] = 0;
    update['low_stock_alerted_at'] = null;
  }

  const { error } = await supabase
    .from('menu_items')
    .update(update)
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[stock] tracking update failed', { code: error.code });
    return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return {
    status: 'saved',
    message: track ? 'Stock tracking is on.' : 'Stock tracking is off.',
    fieldErrors: {},
  };
}
