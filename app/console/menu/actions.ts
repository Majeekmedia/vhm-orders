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
import { canEditItemInScope, canEditCategories, menuEditScopeFor } from '@/lib/station-scope';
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
  /** What this actor may edit in the catalogue: everything, or only their stations. */
  readonly scope: ReturnType<typeof menuEditScopeFor>;
}
type GuardResult = Guarded | { readonly ok: false; readonly state: MenuActionState };

/**
 * Shared guard. `menu.edit` for catalogue changes, `stock.adjust` for stock, because
 * a waiter who may see the menu should not be able to change a price.
 *
 * `menu.edit.station` also passes the `menu.edit` gate (it is a *different* grant, not a
 * weaker one), and the returned `scope` says whether the actor edits everything or only
 * the items of the stations they work. Each action then checks the specific item
 * against that scope with `assertItemInScope`.
 */
async function guard(permission: Permission): Promise<GuardResult> {
  const context = await getConsoleContext();
  if (!context) {
    return {
      ok: false,
      state: { status: 'error', message: 'Not signed in to a business.', fieldErrors: {} },
    };
  }

  const scope = menuEditScopeFor(context.actor);
  const hasPermission =
    allows(context.actor, permission) ||
    // A station-scoped menu editor holds `menu.edit.station` instead of `menu.edit`.
    (permission === 'menu.edit' && scope.kind === 'stations');

  if (!hasPermission) {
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
    scope,
  };
}

/**
 * May this actor edit an item made at `stationId` under `scope`?
 *
 * Returns a ready-made error state when not, or null when allowed. Every item-mutating
 * action calls this immediately after loading the item, so a station editor cannot
 * reach another station's dish by posting its id.
 */
function itemScopeError(scope: Guarded['scope'], stationId: string | null, itemName: string): MenuActionState | null {
  if (canEditItemInScope(scope, stationId)) return null;
  return {
    status: 'error',
    message: `“${itemName}” is not made at your station, so you cannot change it. Ask the owner if it should be moved.`,
    fieldErrors: {},
  };
}

/** Like `itemScopeError`, but for the actions that return nothing. */
function itemScopeErrorVoid(scope: Guarded['scope'], stationId: string | null): boolean {
  return !canEditItemInScope(scope, stationId);
}

/** Are category changes allowed (rename, delete, reorder, hide)? Only whole-menu editors. */
function categoryScopeError(scope: Guarded['scope']): MenuActionState | null {
  if (canEditCategories(scope)) return null;
  return {
    status: 'error',
    message: 'Changing categories needs full menu editing. Ask the owner to do it.',
    fieldErrors: {},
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
  const scopeError = categoryScopeError(guardResult.scope);
  if (scopeError !== null) return scopeError;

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

/**
 * Rename a category, or move it between top level and a parent (FR-010).
 *
 * The parent rules mirror the database trigger `menu_categories_check_parent` exactly,
 * because that trigger raises a raw Postgres exception that a manager cannot read:
 *
 *   - the parent must be in this business (checked with `.eq('business_id', ...)`)
 *   - the parent must itself be top-level (one level of nesting only)
 *   - a category that already has children cannot become a child itself
 *   - a category cannot be its own parent
 *
 * Checking here turns every one of those into a sentence next to the field.
 */
export async function updateCategoryAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;
  const scopeError = categoryScopeError(guardResult.scope);
  if (scopeError !== null) return scopeError;

  const categoryId = String(formData.get('categoryId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) {
    return { status: 'error', message: 'Unknown category.', fieldErrors: {} };
  }

  const name = String(formData.get('name') ?? '').trim();
  const parentRaw = String(formData.get('parentId') ?? '').trim();
  const errors: Record<string, string> = {};

  if (name.length === 0) errors['name'] = 'A category name is required.';
  if (name.length > 80) errors['name'] = 'Category name must be 80 characters or fewer.';

  let parentId: string | null = null;
  if (parentRaw !== '') {
    if (!/^[0-9a-f-]{36}$/i.test(parentRaw)) errors['parentId'] = 'Choose a parent category.';
    else parentId = parentRaw;
  }

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: errors };
  }

  const supabase = getServiceClient();

  const { data: category } = await supabase
    .from('menu_categories')
    .select('id, name')
    .eq('id', categoryId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!category) {
    return { status: 'error', message: 'That category does not exist.', fieldErrors: {} };
  }

  if (parentId !== null) {
    if (parentId === category.id) {
      return {
        status: 'error',
        message: 'A category cannot be moved inside itself.',
        fieldErrors: { parentId: 'Choose a different parent.' },
      };
    }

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

    // Moving a parent under another category would put its own children two levels
    // down, which the database refuses. Say why instead of letting it fail.
    const { count: childCount } = await supabase
      .from('menu_categories')
      .select('id', { count: 'exact', head: true })
      .eq('parent_id', category.id)
      .eq('business_id', guardResult.businessId);

    if ((childCount ?? 0) > 0) {
      return {
        status: 'error',
        message: `“${category.name}” has sub-categories, so it has to stay at the top level. Move or delete them first.`,
        fieldErrors: { parentId: 'This category has sub-categories.' },
      };
    }
  }

  const { error } = await supabase
    .from('menu_categories')
    .update({ name, parent_id: parentId })
    .eq('id', category.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] category update failed', { code: error.code });
    return { status: 'error', message: 'Could not save the category. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: `Saved “${name}”.`, fieldErrors: {} };
}

/**
 * Delete a category (FR-010). Only an empty one.
 *
 * `menu_items.category_id` is `ON DELETE RESTRICT`, because deleting a category that
 * still holds dishes would silently take those dishes off the customer menu. So the
 * delete is refused with a sentence saying how many items are in the way, and the
 * owner moves or deletes them first.
 *
 * Deleting a category also does NOT delete its sub-categories: `parent_id` is
 * `ON DELETE SET NULL`, so they are promoted to top level. That is the safe direction
 * (nothing disappears from the menu) and the message says so.
 */
export async function deleteCategoryAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;
  const scopeError = categoryScopeError(guardResult.scope);
  if (scopeError !== null) return scopeError;

  const categoryId = String(formData.get('categoryId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) {
    return { status: 'error', message: 'Unknown category.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: category } = await supabase
    .from('menu_categories')
    .select('id, name')
    .eq('id', categoryId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!category) {
    return { status: 'error', message: 'That category does not exist.', fieldErrors: {} };
  }

  const { count: itemCount } = await supabase
    .from('menu_items')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', category.id)
    .eq('business_id', guardResult.businessId);

  if ((itemCount ?? 0) > 0) {
    return {
      status: 'error',
      message: `“${category.name}” still has ${itemCount} ${itemCount === 1 ? 'item' : 'items'}. Move them to another category, or delete them, then delete the category.`,
      fieldErrors: {},
    };
  }

  const { count: childCount } = await supabase
    .from('menu_categories')
    .select('id', { count: 'exact', head: true })
    .eq('parent_id', category.id)
    .eq('business_id', guardResult.businessId);

  const { error } = await supabase
    .from('menu_categories')
    .delete()
    .eq('id', category.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] category delete failed', { code: error.code });
    return { status: 'error', message: 'Could not delete the category. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return {
    status: 'saved',
    message:
      (childCount ?? 0) > 0
        ? `Deleted “${category.name}”. Its ${childCount} sub-${childCount === 1 ? 'category is' : 'categories are'} now at the top level.`
        : `Deleted “${category.name}”.`,
    fieldErrors: {},
  };
}

/**
 * Archive a category (FR-010).
 *
 * Archive keeps the row and its history but takes it off the menu: it disappears from
 * both the editor and the customer site. Unlike delete it can never fail on a foreign
 * key, so it is the right answer for "take this section off the menu for good but I do
 * not want to lose it".
 */
export async function archiveCategoryAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;
  const scopeError = categoryScopeError(guardResult.scope);
  if (scopeError !== null) return scopeError;

  const categoryId = String(formData.get('categoryId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) {
    return { status: 'error', message: 'Unknown category.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: category } = await supabase
    .from('menu_categories')
    .select('id, name')
    .eq('id', categoryId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!category) {
    return { status: 'error', message: 'That category does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('menu_categories')
    .update({ status: 'archived' })
    .eq('id', category.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] category archive failed', { code: error.code });
    return { status: 'error', message: 'Could not archive the category. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: `Archived “${category.name}”.`, fieldErrors: {} };
}

export async function toggleCategoryStatusAction(formData: FormData): Promise<void> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return;
  if (!canEditCategories(guardResult.scope)) return;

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
  if (!canEditCategories(guardResult.scope)) return;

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

  /*
   * A station-scoped editor may only create items made at their own station. The
   * station must come from the form (a category default of another station must not
   * let them sidestep the scope); when they send nothing the item would have no
   * station, which is outside everyone's scope but the owner's.
   */
  if (guardResult.scope.kind === 'stations' && !canEditItemInScope(guardResult.scope, resolvedStation)) {
    return {
      status: 'error',
      message:
        'You can only add dishes made at your station. Choose your station from the list.',
      fieldErrors: { stationId: 'Choose a station you work at.' },
    };
  }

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

/**
 * Edit an item (FR-010).
 *
 * Everything about the item the owner can change while looking at it: name,
 * description, price, which category it sits in, and which station prepares it.
 *
 * `stationId` and `categoryId` are optional in the form. When the field is absent the
 * column is left alone, so an older caller that only sends name/price keeps working
 * instead of silently clearing the station.
 */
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
  if (name.length > 120) errors['name'] = 'Item name must be 120 characters or fewer.';
  if (description.length > 1000) errors['description'] = 'Description is too long.';

  const priceKobo = parseNairaToKobo(priceRaw);
  if (priceKobo === null) {
    errors['priceNaira'] = 'Enter a price in naira, such as 2500 or 2500.50.';
  } else if (priceKobo > 1_000_000_000) {
    errors['priceNaira'] = 'That price looks too high. Prices are entered in naira.';
  }

  if (Object.keys(errors).length > 0) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: errors };
  }

  const supabase = getServiceClient();

  // The item must exist in this business, and (for a station editor) be one of theirs.
  const { data: existing } = await supabase
    .from('menu_items')
    .select('id, name, station_id')
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string; station_id: string | null }>();

  if (!existing) {
    return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  }

  const scopeError = itemScopeError(guardResult.scope, existing.station_id, existing.name);
  if (scopeError !== null) return scopeError;

  const update: Record<string, unknown> = {
    name,
    description,
    base_price_kobo: priceKobo!,
  };

  // Category move: only when the form sent the field, and only to a category of this
  // business. A forged id from another tenant would otherwise hit the FK.
  const categoryField = formData.get('categoryId');
  if (categoryField !== null) {
    const categoryId = String(categoryField);
    if (!/^[0-9a-f-]{36}$/i.test(categoryId)) {
      return {
        status: 'error',
        message: 'Nothing was saved.',
        fieldErrors: { categoryId: 'Choose a category.' },
      };
    }
    const { data: category } = await supabase
      .from('menu_categories')
      .select('id')
      .eq('id', categoryId)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string }>();
    if (!category) {
      return {
        status: 'error',
        message: 'That category does not exist.',
        fieldErrors: { categoryId: 'Choose a category.' },
      };
    }
    update['category_id'] = category.id;
  }

  // Station: an empty string means "no station", which is a real choice (the item is
  // prepared nowhere in particular), so an empty value clears the column.
  const stationField = formData.get('stationId');
  if (stationField !== null) {
    const stationId = String(stationField);
    if (stationId === '') {
      /*
       * Only a whole-menu editor may take an item off every station: a station editor
       * would be moving the dish out of the scope they were granted, and out of anyone
       * else's ability to find it in their station list.
       */
      if (!canEditCategories(guardResult.scope)) {
        return {
          status: 'error',
          message: 'You can choose one of your stations, but not clear the station.',
          fieldErrors: { stationId: 'Choose a station you work at.' },
        };
      }
      update['station_id'] = null;
    } else if (!/^[0-9a-f-]{36}$/i.test(stationId)) {
      return {
        status: 'error',
        message: 'Nothing was saved.',
        fieldErrors: { stationId: 'Choose a station.' },
      };
    } else {
      const { data: station } = await supabase
        .from('stations')
        .select('id')
        .eq('id', stationId)
        .eq('business_id', guardResult.businessId)
        .maybeSingle<{ id: string }>();
      if (!station) {
        return {
          status: 'error',
          message: 'That station does not exist.',
          fieldErrors: { stationId: 'Choose a station.' },
        };
      }
      /*
       * A station editor may move their dish only to another station they work at, or
       * keep it where it is. Moving it elsewhere would hand it out of their own scope
       * and into someone else's kitchen.
       */
      if (
        guardResult.scope.kind === 'stations' &&
        !canEditItemInScope(guardResult.scope, station.id)
      ) {
        return {
          status: 'error',
          message: 'You can only choose a station you work at.',
          fieldErrors: { stationId: 'Choose a station you work at.' },
        };
      }
      update['station_id'] = station.id;
    }
  }

  const { error } = await supabase
    .from('menu_items')
    .update(update)
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] item update failed', { code: error.code });
    return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: 'Saved.', fieldErrors: {} };
}

/**
 * Delete an item (FR-010).
 *
 * Three cases, and the message for each one matters more than the code:
 *
 *   - **The item has stock history.** `stock_adjustments` is append-only — a DELETE
 *     raises `restrict_violation` while the business exists — so the row cannot go.
 *     Rather than surfacing "record a correcting entry instead", the action checks the
 *     count first and tells the owner to hide or archive the item instead. That is
 *     the honest answer: stock history is a record of something that happened and is
 *     not the owner's to erase.
 *   - **The item has been ordered.** Allowed. `order_items` keeps its own snapshot of
 *     name, price and options, and its `item_id` is `ON DELETE SET NULL`, so every old
 *     receipt still reads correctly.
 *   - **A plain item.** Deleted; its variants and add-on links cascade.
 */
export async function deleteItemAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) {
    return { status: 'error', message: 'Unknown item.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: item } = await supabase
    .from('menu_items')
    .select('id, name, station_id')
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string; station_id: string | null }>();

  if (!item) {
    return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  }

  const scopeError = itemScopeError(guardResult.scope, item.station_id, item.name);
  if (scopeError !== null) return scopeError;

  const { count: adjustmentCount } = await supabase
    .from('stock_adjustments')
    .select('id', { count: 'exact', head: true })
    .eq('item_id', item.id);

  if ((adjustmentCount ?? 0) > 0) {
    return {
      status: 'error',
      message: `“${item.name}” has stock history, which is kept as a permanent record. Hide or archive it instead — it disappears from the menu either way.`,
      fieldErrors: {},
    };
  }

  const { error } = await supabase
    .from('menu_items')
    .delete()
    .eq('id', item.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] item delete failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not delete the item. Hide or archive it instead.',
      fieldErrors: {},
    };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: `Deleted “${item.name}”.`, fieldErrors: {} };
}

/**
 * Delete several items at once (client request 2026-12-28, Alex / Blessing).
 *
 * ## Why
 *
 * A category cannot be deleted while it holds items (FK is `ON DELETE RESTRICT`), so the
 * message says "move or delete them first". Before this the only way to empty a category
 * was to delete its dishes one at a time — the exact workflow Alex hit when Blessing
 * wanted to remove a category by mistake. Bulk select turns 20 deletes into one.
 *
 * ## Why the result is a partial success, not all-or-nothing
 *
 * The same rule as the single delete applies per item: an item with `stock_adjustments`
 * history cannot be deleted (append-only trigger) and must be archived instead. If a
 * selection contains one such item, refusing all of them would make the feature useless
 * for the common case (a category of plain dishes with one tracked item). So the action
 * deletes what it can and reports which ones were skipped and why — the caller shows a
 * count, and the skipped items stay selected so the owner can archive them.
 */
export async function deleteItemsAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;

  const raw = formData.getAll('itemIds').map((value) => String(value));
  const ids = [...new Set(raw)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));

  if (ids.length === 0) {
    return { status: 'error', message: 'Select at least one item.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // Load only items of THIS business — an id from another tenant matches nothing.
  const { data: items } = await supabase
    .from('menu_items')
    .select('id, name, station_id')
    .in('id', ids)
    .eq('business_id', guardResult.businessId)
    .returns<{ id: string; name: string; station_id: string | null }[]>();

  if (!items || items.length === 0) {
    return { status: 'error', message: 'Those items do not exist.', fieldErrors: {} };
  }

  // A station editor can only delete their own dishes; anything else is skipped, not
  // silently deleted, and said so.
  const inScope = items.filter((item) => canEditItemInScope(guardResult.scope, item.station_id));
  const outOfScope = items.filter((item) => !canEditItemInScope(guardResult.scope, item.station_id));
  if (inScope.length === 0) {
    return {
      status: 'error',
      message: 'None of the selected items are made at your station.',
      fieldErrors: {},
    };
  }

  // Which of them have stock history? Those cannot go (append-only trigger) — the same
  // rule the single delete applies, checked in one query rather than one per item.
  const { data: adjustmentRows } = await supabase
    .from('stock_adjustments')
    .select('item_id')
    .in('item_id', inScope.map((item) => item.id))
    .returns<{ item_id: string }[]>();
  const withHistory = new Set((adjustmentRows ?? []).map((row) => row.item_id));

  const deletable = inScope.filter((item) => !withHistory.has(item.id));
  const keptForHistory = inScope.filter((item) => withHistory.has(item.id));

  if (deletable.length > 0) {
    const { error } = await supabase
      .from('menu_items')
      .delete()
      .in('id', deletable.map((item) => item.id))
      .eq('business_id', guardResult.businessId);

    if (error) {
      console.error('[menu] bulk delete failed', { code: error.code });
      return {
        status: 'error',
        message: 'Could not delete the selected items. Please try again.',
        fieldErrors: {},
      };
    }
  }

  revalidateMenu(guardResult.slug);

  const deleted = deletable.length;
  if (deleted === 0) {
    const names = keptForHistory.map((item) => `“${item.name}”`).join(', ');
    return {
      status: 'error',
      message: `${names || 'The selected items'} ${keptForHistory.length === 1 ? 'has' : 'have'} stock history, which is kept as a permanent record. Archive instead — ${keptForHistory.length === 1 ? 'it disappears' : 'they disappear'} from the menu either way.`,
      fieldErrors: {},
    };
  }

  const parts: string[] = [`Deleted ${deleted} ${deleted === 1 ? 'item' : 'items'}.`];
  if (keptForHistory.length > 0) {
    parts.push(
      `Skipped ${keptForHistory.length} with stock history — archive ${keptForHistory.length === 1 ? 'it' : 'them'} instead.`,
    );
  }
  if (outOfScope.length > 0) {
    parts.push(`Skipped ${outOfScope.length} ${outOfScope.length === 1 ? 'item' : 'items'} made at another station.`);
  }

  return { status: 'saved', message: parts.join(' '), fieldErrors: {} };
}

/**
 * Archive an item (FR-010).
 *
 * Archived items disappear from the editor and the customer menu but keep the row, its
 * stock history and its old order references. It is the state to reach for when a dish
 * is gone for good.
 */
export async function archiveItemAction(
  _previous: MenuActionState,
  formData: FormData,
): Promise<MenuActionState> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) {
    return { status: 'error', message: 'Unknown item.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  const { data: item } = await supabase
    .from('menu_items')
    .select('id, name, station_id')
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string; station_id: string | null }>();

  if (!item) {
    return { status: 'error', message: 'That item does not exist.', fieldErrors: {} };
  }

  const scopeError = itemScopeError(guardResult.scope, item.station_id, item.name);
  if (scopeError !== null) return scopeError;

  const { error } = await supabase
    .from('menu_items')
    .update({ status: 'archived' })
    .eq('id', item.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[menu] item archive failed', { code: error.code });
    return { status: 'error', message: 'Could not archive the item. Please try again.', fieldErrors: {} };
  }

  revalidateMenu(guardResult.slug);
  return { status: 'saved', message: `Archived “${item.name}”.`, fieldErrors: {} };
}

export async function toggleItemStatusAction(formData: FormData): Promise<void> {
  const guardResult = await guard('menu.edit');
  if (!guardResult.ok) return;

  const itemId = String(formData.get('itemId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return;

  const supabase = getServiceClient();
  const { data: item } = await supabase
    .from('menu_items')
    .select('id, status, station_id')
    .eq('id', itemId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; status: string; station_id: string | null }>();

  if (!item) return;
  if (itemScopeErrorVoid(guardResult.scope, item.station_id)) return;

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
