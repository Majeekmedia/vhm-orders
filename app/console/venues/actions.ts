/**
 * Venue and service point management (FR-013, FR-015, FR-016).
 *
 * ## Why this screen exists before ordering
 *
 * Without a service point there is no QR code, and without a QR code there is nothing to
 * scan. This is the smallest screen that makes the ordering loop demonstrable end to end.
 *
 * ## The QR code itself
 *
 * Rendered as a link the owner can open, plus the raw URL as text they can copy into any
 * QR generator. Generating a QR *image* server-side needs a library; the URL is the part
 * that must be right, and it is the part a wrong implementation would silently break. A
 * print sheet with images is recorded as remaining work rather than faked with a broken
 * image.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { normaliseLayout } from '@/lib/branding';
import { generateQrToken, validateServicePoint, validateVenue } from '@/lib/venues';

export interface VenueActionState {
  readonly status: 'idle' | 'saved' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

async function guard(): Promise<
  | { ok: true; businessId: string; slug: string }
  | { ok: false; state: VenueActionState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return { ok: false, state: { status: 'error', message: 'Not signed in.', fieldErrors: {} } };
  }
  if (!allows(context.actor, 'venue.manage')) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to manage venues.',
        fieldErrors: {},
      },
    };
  }
  return { ok: true, businessId: context.business.id, slug: context.business.slug };
}

export async function createVenueAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const validation = validateVenue({
    name: String(formData.get('name') ?? ''),
    kind: String(formData.get('kind') ?? ''),
    slug: String(formData.get('slug') ?? ''),
    description: String(formData.get('description') ?? ''),
    coverImageUrl: String(formData.get('coverImageUrl') ?? ''),
  });

  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const supabase = getServiceClient();

  /*
   * Slugs are unique per business (the index is on business_id + slug), so a collision is
   * a real thing the owner must be told about - "two venues called bar" is a mistake, not
   * something to silently rename.
   */
  const { data: clash } = await supabase
    .from('venues')
    .select('id')
    .eq('business_id', guardResult.businessId)
    .eq('slug', validation.slug)
    .maybeSingle<{ id: string }>();

  if (clash) {
    return {
      status: 'error',
      message: 'Nothing was saved.',
      fieldErrors: { slug: 'Another venue already uses that address. Pick a different one.' },
    };
  }

  const { error } = await supabase.from('venues').insert({
    business_id: guardResult.businessId,
    name: validation.name,
    kind: validation.kind,
    slug: validation.slug,
    description: validation.description,
    cover_image_url: validation.coverImageUrl,
  });

  if (error) {
    console.error('[venues] create failed', { code: error.code });
    return { status: 'error', message: 'Could not create the venue. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return { status: 'saved', message: `Added ${validation.name}.`, fieldErrors: {} };
}

export async function createServicePointAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const venueId = String(formData.get('venueId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(venueId)) {
    return { status: 'error', message: 'Unknown venue.', fieldErrors: {} };
  }

  const capacityRaw = String(formData.get('capacity') ?? '').trim();
  const validation = validateServicePoint({
    label: String(formData.get('label') ?? ''),
    kind: String(formData.get('kind') ?? ''),
    capacity: capacityRaw === '' ? null : Number(capacityRaw),
  });

  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const supabase = getServiceClient();

  // The venue must belong to this business. The service_points trigger also enforces
  // cross-tenant consistency, but this gives a readable message instead of a constraint.
  const { data: venue } = await supabase
    .from('venues')
    .select('id')
    .eq('id', venueId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string }>();

  if (!venue) {
    return { status: 'error', message: 'That venue does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase.from('service_points').insert({
    business_id: guardResult.businessId,
    venue_id: venueId,
    label: validation.name,
    kind: validation.kind,
    capacity: capacityRaw === '' ? null : Number(capacityRaw),
    // A new point starts inactive: FR-016 says staff activate it for a shift.
    status: 'inactive',
    qr_token: generateQrToken(),
  });

  if (error) {
    console.error('[venues] service point failed', { code: error.code });
    return { status: 'error', message: 'Could not add that point. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return { status: 'saved', message: `${validation.name} added. Its QR is below.`, fieldErrors: {} };
}

/**
 * Regenerate a venue's QR token (FR-015, client decision 2026-12-24).
 *
 * One QR per venue. Regenerating **invalidates the old token**, which is the point: a
 * written-off or leaked sticker can be replaced, and every copy of the old code stops
 * working at once. The venue's old table tokens are left alone - they are legacy and
 * still resolve to the venue until someone reprints.
 *
 * A POST form, not a link: regenerating is destructive to printed stickers and must not
 * be happenable by a prefetch.
 */
export async function regenerateQrAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const venueId = String(formData.get('venueId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(venueId)) {
    return { status: 'error', message: 'Unknown venue.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // Scoped to this business: a forged id from another tenant matches nothing.
  const { data: venue } = await supabase
    .from('venues')
    .select('id, name')
    .eq('id', venueId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!venue) {
    return { status: 'error', message: 'That venue does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('venues')
    .update({ qr_token: generateQrToken() })
    .eq('id', venue.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[venues] qr regenerate failed', { code: error.code });
    return { status: 'error', message: 'Could not regenerate the QR code. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return {
    status: 'saved',
    message: `${venue.name}: a new QR code was issued. Every previously printed copy of this venue's code no longer works - print the new one.`,
    fieldErrors: {},
  };
}

/**
 * Open or close a venue for ordering.
 *
 * Client decision 2026-12-24: ordering now hangs off the VENUE, not off a table, so the
 * owner needs a venue-level switch. Closing a venue makes its QR show the menu but refuse
 * orders; opening it makes the QR orderable. Per-table Open/Closed still exists for
 * venues that ask which table the guest is at.
 */
export async function setVenueOpenAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const venueId = String(formData.get('venueId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(venueId)) {
    return { status: 'error', message: 'Unknown venue.', fieldErrors: {} };
  }

  const open = String(formData.get('open') ?? '') === 'true';
  const supabase = getServiceClient();

  const { data: venue } = await supabase
    .from('venues')
    .select('id, name')
    .eq('id', venueId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!venue) {
    return { status: 'error', message: 'That venue does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('venues')
    .update({ is_active: open })
    .eq('id', venue.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[venues] open state failed', { code: error.code });
    return { status: 'error', message: 'Could not save the setting. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return {
    status: 'saved',
    message: open ? `${venue.name} is open for ordering.` : `${venue.name} is closed for ordering.`,
    fieldErrors: {},
  };
}

/**
 * Set or clear a venue's menu layout override (FR-008).
 *
 * FR-008: the layout is "set at business level with optional per-venue override".
 * Empty string means "use the business setting" and removes the key from the venue's
 * `theme_override` blob rather than storing a sentinel - the blob is shared with other
 * theme overrides, so only `menuLayout` is touched and the rest is preserved.
 */
export async function setVenueLayoutAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const venueId = String(formData.get('venueId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(venueId)) {
    return { status: 'error', message: 'Unknown venue.', fieldErrors: {} };
  }

  const rawLayout = String(formData.get('menuLayout') ?? '').trim();
  const nextLayout = rawLayout === '' ? null : normaliseLayout(rawLayout);
  if (rawLayout !== '' && nextLayout === null) {
    return {
      status: 'error',
      message: 'Choose one of the three layouts, or "Use the business setting".',
      fieldErrors: {},
    };
  }

  const supabase = getServiceClient();

  // Scoped to this business: a forged id from another tenant matches nothing.
  const { data: venue } = await supabase
    .from('venues')
    .select('id, name, theme_override')
    .eq('id', venueId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string; theme_override: Record<string, unknown> | null }>();

  if (!venue) {
    return { status: 'error', message: 'That venue does not exist.', fieldErrors: {} };
  }

  /*
   * Merge into the existing blob rather than replacing it, because `theme_override` can
   * carry other per-venue overrides later. Clearing removes just this key.
   */
  const merged: Record<string, unknown> = { ...(venue.theme_override ?? {}) };
  if (nextLayout === null) delete merged['menuLayout'];
  else merged['menuLayout'] = nextLayout;

  const { error } = await supabase
    .from('venues')
    .update({ theme_override: Object.keys(merged).length === 0 ? null : merged })
    .eq('id', venue.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[venues] layout override failed', { code: error.code });
    return { status: 'error', message: 'Could not save the layout. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return {
    status: 'saved',
    message:
      nextLayout === null
        ? `${venue.name} now uses the business menu layout.`
        : `${venue.name} uses the ${nextLayout} layout.`,
    fieldErrors: {},
  };
}

/**
 * Toggle "ask the guest which table they are at" for a venue (client decision
 * 2026-12-22): when on, the venue page asks the guest to pick a table before ordering.
 */
export async function setAskTableOnScanAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const venueId = String(formData.get('venueId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(venueId)) {
    return { status: 'error', message: 'Unknown venue.', fieldErrors: {} };
  }

  const ask = String(formData.get('askTableOnScan') ?? '') === 'true';

  const supabase = getServiceClient();
  const { data: venue } = await supabase
    .from('venues')
    .select('id, name')
    .eq('id', venueId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!venue) {
    return { status: 'error', message: 'That venue does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('venues')
    .update({ ask_table_on_scan: ask })
    .eq('id', venue.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[venues] ask_table_on_scan failed', { code: error.code });
    return { status: 'error', message: 'Could not save the setting. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return {
    status: 'saved',
    message: ask
      ? `${venue.name} will ask guests which table they are at.`
      : `${venue.name} will not ask for a table number.`,
    fieldErrors: {},
  };
}

/**
 * Activate or deactivate a service point (FR-016).
 *
 * A POST form, not a link: activating a table lets a customer order, which is not
 * something a prefetch or a stray GET should be able to do.
 */
export async function toggleServicePointAction(
  _previous: VenueActionState,
  formData: FormData,
): Promise<VenueActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const servicePointId = String(formData.get('servicePointId') ?? '');
  const activate = String(formData.get('activate') ?? '') === 'true';

  if (!/^[0-9a-f-]{36}$/i.test(servicePointId)) {
    return { status: 'error', message: 'Unknown point.', fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // Scoped to this business: a forged id from another tenant matches nothing.
  const { data: point } = await supabase
    .from('service_points')
    .select('id, label')
    .eq('id', servicePointId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; label: string }>();

  if (!point) {
    return { status: 'error', message: 'That point does not exist.', fieldErrors: {} };
  }

  const { error } = await supabase
    .from('service_points')
    .update({
      status: activate ? 'active' : 'inactive',
      activated_at: activate ? new Date().toISOString() : null,
    })
    .eq('id', point.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[venues] activation failed', { code: error.code });
    return { status: 'error', message: 'Could not update that point. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/venues');
  return {
    status: 'saved',
    message: activate
      ? `${point.label} is open for ordering.`
      : `${point.label} is closed. Scanning it will tell guests to ask staff.`,
    fieldErrors: {},
  };
}
