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
import { decideVenueItemWrite, parsePriceOverrideNaira } from '@/lib/venue-pricing';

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
