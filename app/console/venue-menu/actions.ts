/**
 * Per-venue availability and price overrides (FR-013).
 *
 * FR-013: "An item may be offered at some venues and not others, and may carry a
 * venue-specific price overriding the business price."
 *
 * This is the missing console screen that writes `venue_items`. The resolver and
 * triggers already interpret the rows; what was absent was any way for a manager to
 * produce them other than SQL.
 *
 * ## The guard, and the tenant check
 *
 * Session -> membership -> `menu.edit`, the same as the menu screen. The business id
 * always comes from `getConsoleContext()`, never the form. Both the venue and the item
 * are re-checked to belong to that business before a row is written, because a
 * forged id from another tenant would otherwise be a way to price or exclude a
 * competitor's dish.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { decideVenueItemWrite, parsePriceOverrideNaira, planVenueVisibilityWrites } from '@/lib/venue-pricing';

export interface VenueMenuState {
  readonly status: 'idle' | 'saved' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

async function guard(): Promise<
  { ok: true; businessId: string; slug: string } | { ok: false; state: VenueMenuState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return { ok: false, state: { status: 'error', message: 'Not signed in.', fieldErrors: {} } };
  }
  if (!allows(context.actor, 'menu.edit')) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to change the menu.',
        fieldErrors: {},
      },
    };
  }
  return { ok: true, businessId: context.business.id, slug: context.business.slug };
}

function revalidate(slug: string) {
  revalidatePath('/console/venue-menu');
  revalidatePath('/console/menu');
  revalidatePath(`/${slug}`);
}

/**
 * Save one (item, venue) pair: offered or excluded, and optionally at a venue price.
 *
 * The three-state meaning lives in `decideVenueItemWrite` (pure, tested): offered at
 * the business price deletes the row; excluded writes `is_available = false`; a price
 * override upserts. The screen always submits a complete pair so this action never has
 * to merge partial state.
 */
export async function saveVenueMenuItemAction(
  _previous: VenueMenuState,
  formData: FormData,
): Promise<VenueMenuState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const itemId = String(formData.get('itemId') ?? '').trim();
  const venueId = String(formData.get('venueId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(itemId) || !/^[0-9a-f-]{36}$/i.test(venueId)) {
    return { status: 'error', message: 'Unknown item or venue.', fieldErrors: {} };
  }

  // A checkbox is absent when unchecked, so the form also sends a hidden "0".
  const offered = String(formData.get('offered') ?? '') === 'true';

  const price = parsePriceOverrideNaira(String(formData.get('priceOverrideNaira') ?? ''));
  if (price.error !== null) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: { priceOverride: price.error } };
  }

  const supabase = getServiceClient();

  const [{ data: item }, { data: venue }] = await Promise.all([
    supabase
      .from('menu_items')
      .select('id, name')
      .eq('id', itemId)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string; name: string }>(),
    supabase
      .from('venues')
      .select('id, name')
      .eq('id', venueId)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{ id: string; name: string }>(),
  ]);

  if (!item || !venue) {
    return { status: 'error', message: 'That item or venue does not exist.', fieldErrors: {} };
  }

  const write = decideVenueItemWrite({ offered, priceOverrideKobo: price.value });

  if (write.kind === 'delete') {
    const { error } = await supabase
      .from('venue_items')
      .delete()
      .eq('venue_id', venue.id)
      .eq('item_id', item.id);
    if (error) {
      console.error('[venue-menu] clear override failed', { code: error.code });
      return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
    }
    revalidate(guardResult.slug);
    return {
      status: 'saved',
      message: `${item.name} at ${venue.name}: offered at the business price.`,
      fieldErrors: {},
    };
  }

  const { error } = await supabase.from('venue_items').upsert(
    {
      venue_id: venue.id,
      item_id: item.id,
      is_available: write.isAvailable,
      price_override_kobo: write.priceOverrideKobo,
    },
    { onConflict: 'venue_id,item_id' },
  );

  if (error) {
    console.error('[venue-menu] upsert failed', { code: error.code });
    return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
  }

  revalidate(guardResult.slug);
  return {
    status: 'saved',
    message: write.isAvailable
      ? `${item.name} at ${venue.name}: offered at a venue price.`
      : `${item.name} is excluded from ${venue.name}.`,
    fieldErrors: {},
  };
}

/**
 * Show or hide a whole group of dishes at one venue (client request 2026-12-28).
 *
 * ## The problem this solves
 *
 * "I wouldn't want customers scanning the bar QR to see the basketball court items."
 * Every dish defaults to visible at every venue, so a compound with a bar, a restaurant
 * and a court had to hide the food from the bar, and the drinks from the restaurant, one
 * dish at a time. This is the bulk version: pick a venue, pick a whole category (or a
 * station's dishes), and hide or show them in one go.
 *
 * ## Both directions
 *
 * `offered = true` shows the group (and leaves a dish at whatever venue price it already
 * had); `offered = false` hides it. So the owner can say "the bar shows only the bar's
 * drinks" AND "the bar also shows the restaurant's menu" — the same control, two
 * directions.
 *
 * `mode` selects the group by what the owner sees in the console:
 *   - `category` -> every non-archived dish in that category of this business
 *   - `station`  -> every non-archived dish made at that station
 * Either way both the venue and the ids are re-checked against this business, and the
 * write is `planVenueVisibilityWrites` (pure, tested) applied to the current overrides.
 */
export async function setVenueGroupVisibilityAction(
  _previous: VenueMenuState,
  formData: FormData,
): Promise<VenueMenuState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const venueId = String(formData.get('venueId') ?? '').trim();
  const mode = String(formData.get('mode') ?? '');
  const targetId = String(formData.get('targetId') ?? '').trim();
  const offered = String(formData.get('offered') ?? '') === 'true';

  if (!/^[0-9a-f-]{36}$/i.test(venueId) || !/^[0-9a-f-]{36}$/i.test(targetId)) {
    return { status: 'error', message: 'Unknown venue or group.', fieldErrors: {} };
  }
  if (mode !== 'category' && mode !== 'station') {
    return { status: 'error', message: 'Unknown group.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // Re-check the venue belongs to this business.
  const { data: venue } = await supabase
    .from('venues')
    .select('id, name')
    .eq('id', venueId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();
  if (!venue) {
    return { status: 'error', message: 'That venue does not exist.', fieldErrors: {} };
  }

  /*
   * Resolve the group to a concrete item list in this business. A forged id from
   * another tenant simply selects nothing.
   */
  const groupQuery =
    mode === 'category'
      ? supabase
          .from('menu_items')
          .select('id, name')
          .eq('category_id', targetId)
          .eq('business_id', guardResult.businessId)
          .neq('status', 'archived')
      : supabase
          .from('menu_items')
          .select('id, name')
          .eq('station_id', targetId)
          .eq('business_id', guardResult.businessId)
          .neq('status', 'archived');

  const { data: groupItems } = await groupQuery.returns<{ id: string; name: string }[]>();
  const items = groupItems ?? [];
  if (items.length === 0) {
    return {
      status: 'error',
      message: 'There are no dishes in that group to change.',
      fieldErrors: {},
    };
  }

  // Current overrides for this venue, so a venue price already set is kept.
  const { data: overrideRows } = await supabase
    .from('venue_items')
    .select('item_id, price_override_kobo')
    .eq('venue_id', venue.id)
    .in('item_id', items.map((item) => item.id))
    .returns<{ item_id: string; price_override_kobo: number | null }[]>();
  const priceByItem = new Map((overrideRows ?? []).map((row) => [row.item_id, row.price_override_kobo] as const));

  const writes = planVenueVisibilityWrites(
    items.map((item) => ({ itemId: item.id, priceOverrideKobo: priceByItem.get(item.id) ?? null })),
    offered,
  );

  /*
   * One upsert for the whole group. `offered = true` with no price: those rows are
   * deleted (back to the sparse "offered everywhere at the business price" state), so
   * they are split out rather than upserted as `is_available: true`.
   */
  const toUpsert = writes.filter(
    (write) => !(write.offered && write.priceOverrideKobo === null),
  );
  const toDelete = writes.filter((write) => write.offered && write.priceOverrideKobo === null);

  if (toUpsert.length > 0) {
    const { error } = await supabase.from('venue_items').upsert(
      toUpsert.map((write) => ({
        venue_id: venue.id,
        item_id: write.itemId,
        is_available: write.offered,
        price_override_kobo: write.priceOverrideKobo,
      })),
      { onConflict: 'venue_id,item_id' },
    );
    if (error) {
      console.error('[venue-menu] group upsert failed', { code: error.code });
      return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
    }
  }

  if (toDelete.length > 0) {
    const { error } = await supabase
      .from('venue_items')
      .delete()
      .eq('venue_id', venue.id)
      .in('item_id', toDelete.map((write) => write.itemId));
    if (error) {
      console.error('[venue-menu] group clear failed', { code: error.code });
      return { status: 'error', message: 'Could not save. Please try again.', fieldErrors: {} };
    }
  }

  revalidate(guardResult.slug);
  const groupName = await resolveGroupName(supabase, guardResult.businessId, mode, targetId);
  return {
    status: 'saved',
    message: offered
      ? `${groupName} is now shown at ${venue.name}.`
      : `${groupName} is now hidden at ${venue.name}.`,
    fieldErrors: {},
  };
}

/** The group's display name for the confirmation line ("Drinks", "Kitchen dishes"). */
async function resolveGroupName(
  supabase: ReturnType<typeof getServiceClient>,
  businessId: string,
  mode: 'category' | 'station',
  id: string,
): Promise<string> {
  if (mode === 'category') {
    const { data } = await supabase
      .from('menu_categories')
      .select('name')
      .eq('id', id)
      .eq('business_id', businessId)
      .maybeSingle<{ name: string }>();
    return data?.name ?? 'That category';
  }
  const { data } = await supabase
    .from('stations')
    .select('name')
    .eq('id', id)
    .eq('business_id', businessId)
    .maybeSingle<{ name: string }>();
  return data?.name ? `${data.name} dishes` : 'That station';
}
