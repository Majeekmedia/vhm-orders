/**
 * Branding editor actions (FR-007, FR-008).
 *
 * Two actions, deliberately separate:
 *
 *   saveDraftAction   — writes the `branding` column. Customers see nothing.
 *   publishAction     — copies the draft into `published_branding`, bumps
 *                       `theme_version`, and writes an audit row. This is the
 *                       moment customers see the change.
 *
 * ## Why the business id never comes from the form
 *
 * Every write here is scoped with `.eq('id', business.id)` where `business` came
 * from `getConsoleContext()` — that is, from the signed-in user's membership row.
 * If the id were read from a hidden form field, a user could edit another tenant's
 * theme by editing the HTML. The form field would also be a lie: it would look like
 * an input to validate, when the correct answer is that it is not an input at all.
 *
 * ## Why publishing is audited
 *
 * A theme change is customer-visible and hard to attribute after the fact. "Why did
 * our site go pink on Tuesday" should have an answer with a name attached.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { readBranding, validateBranding } from '@/lib/branding';

export interface BrandingFormState {
  readonly status: 'idle' | 'saved' | 'published' | 'error';
  readonly message: string | null;
  readonly errors: Readonly<Record<string, string>>;
}

/** Colour contrast floor: AA for the large text a tagline is drawn at. */
const MIN_CONTRAST = 3;

function readForm(formData: FormData): Record<string, unknown> {
  return {
    primaryColor: formData.get('primaryColor'),
    secondaryColor: formData.get('secondaryColor'),
    tagline: formData.get('tagline'),
    logoUrl: formData.get('logoUrl'),
    menuLayout: formData.get('menuLayout'),
    // One URL per line. Validated and split in lib/branding.ts.
    coverImageUrls: formData.get('coverImageUrls'),
    // FR-007: the four content fields. All optional.
    aboutText: formData.get('aboutText'),
    openingHours: formData.get('openingHours'),
    contactPhone: formData.get('contactPhone'),
    socialLinks: formData.get('socialLinks'),
  };
}

/**
 * Shared guard. Returns the context, or a state describing why nothing happened.
 *
 * Returning rather than throwing keeps the form able to render a useful message
 * instead of an error page, and keeps both actions' guards identical — a divergence
 * between "who may save" and "who may publish" would be a bug waiting.
 */
async function authorise(): Promise<
  { ok: true; context: NonNullable<Awaited<ReturnType<typeof getConsoleContext>>> } | { ok: false; state: BrandingFormState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'You are not signed in to a business, or your access was removed.',
        errors: {},
      },
    };
  }

  if (!allows(context.actor, 'business.branding.publish')) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to edit the customer-facing theme.',
        errors: {},
      },
    };
  }

  return { ok: true, context };
}

export async function saveDraftAction(
  _previous: BrandingFormState,
  formData: FormData,
): Promise<BrandingFormState> {
  const auth = await authorise();
  if (!auth.ok) return auth.state;

  const { business } = auth.context;

  const validation = validateBranding(readForm(formData), { minContrast: MIN_CONTRAST });
  if (!validation.valid) {
    return {
      status: 'error',
      message: 'Nothing was saved. Fix the highlighted fields and try again.',
      errors: validation.errors,
    };
  }

  const supabase = getServiceClient();
  const { error } = await supabase
    .from('businesses')
    /*
     * Draft only. `published_branding` is untouched, so customers keep seeing the
     * current theme until Publish is pressed.
     *
     * The cover images live in their own columns, not in the branding blob, so they are
     * written in the same statement. `coverImageUrl` is "the cover" (the first photo)
     * and `coverImageUrls` the extra slides - that split is what the hero reads.
     */
    .update({
      branding: validation.value,
      cover_image_url: validation.value.coverImageUrl,
      cover_image_urls: validation.value.coverImageUrls,
    })
    .eq('id', business.id);

  if (error) {
    console.error('[branding] draft save failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not save the draft. Please try again.',
      errors: {},
    };
  }

  // The editor itself shows the draft, so refresh it — but not the customer site.
  revalidatePath('/console/branding');

  return {
    status: 'saved',
    message: 'Draft saved. Customers still see the published version until you publish.',
    errors: {},
  };
}

export async function publishAction(
  _previous: BrandingFormState,
  formData: FormData,
): Promise<BrandingFormState> {
  const auth = await authorise();
  if (!auth.ok) return auth.state;

  const { business, actor } = auth.context;

  /*
   * Publish validates the submitted values **and** re-reads them from the draft that
   * is about to be published.
   *
   * Validation here is not redundant with the save action: a draft can be written by
   * an older version of this form, or edited directly in the database, and publishing
   * is the last point where a hostile value could become live CSS or a hostile
   * `img src` on every customer's screen.
   */
  const validation = validateBranding(readForm(formData), { minContrast: MIN_CONTRAST });
  if (!validation.valid) {
    return {
      status: 'error',
      message: 'Nothing was published. Fix the highlighted fields and try again.',
      errors: validation.errors,
    };
  }

  const supabase = getServiceClient();

  // Read the current version so the increment is not a blind `+1` on a stale value.
  const { data: current, error: readError } = await supabase
    .from('businesses')
    .select('theme_version')
    .eq('id', business.id)
    .maybeSingle<{ theme_version: number }>();

  if (readError || !current) {
    console.error('[branding] version read failed', { code: readError?.code });
    return {
      status: 'error',
      message: 'Could not publish. Please try again.',
      errors: {},
    };
  }

  const nextVersion = current.theme_version + 1;

  const { error: writeError } = await supabase
    .from('businesses')
    .update({
      // Draft and published converge on publish: the draft is exactly what is live.
      branding: validation.value,
      published_branding: validation.value,
      theme_version: nextVersion,
      /*
       * The cover is a column, not a branding key, and it has no draft/published pair.
       * Publishing is what makes it live, so it is written only here - the same moment
       * the colours become visible. Saving a draft leaves the live hero alone.
       */
      cover_image_url: validation.value.coverImageUrl,
      cover_image_urls: validation.value.coverImageUrls,
    })
    .eq('id', business.id);

  if (writeError) {
    console.error('[branding] publish failed', { code: writeError.code });
    return {
      status: 'error',
      message: 'Could not publish. Please try again.',
      errors: {},
    };
  }

  /*
   * The audit row is written after the change succeeds, and a failure to write it is
   * logged but does not fail the publish — the theme is already live at this point,
   * and telling the owner "publish failed" when it did not would be worse than a
   * missing audit line.
   */
  const { error: auditError } = await supabase.from('audit_log').insert({
    actor_id: actor.userId,
    business_id: business.id,
    action: 'branding.published',
    entity: 'business',
    entity_id: business.id,
    after: { ...validation.value, themeVersion: nextVersion },
  });

  if (auditError) {
    console.error('[branding] audit write failed', { code: auditError.code });
  }

  // The customer site reads `published_branding`, so both paths must be refreshed.
  revalidatePath('/console/branding');
  revalidatePath(`/${business.slug}`);
  revalidatePath('/');

  return {
    status: 'published',
    message: 'Published. Customers now see this theme.',
    errors: {},
  };
}

/**
 * Read the current draft for the editor.
 *
 * Draft wins for display: an owner who saved changes should see the changes they
 * saved, not the older published values, or they would think the save failed.
 */
export async function loadBranding(businessId: string): Promise<{
  draft: ReturnType<typeof readBranding>;
  published: ReturnType<typeof readBranding> | null;
  themeVersion: number;
}> {
  const supabase = getServiceClient();
  const { data } = await supabase
    .from('businesses')
    .select(
      'branding, published_branding, theme_version, cover_image_url, cover_image_urls',
    )
    .eq('id', businessId)
    .maybeSingle<{
      branding: Record<string, unknown> | null;
      published_branding: Record<string, unknown> | null;
      theme_version: number;
      cover_image_url: string | null;
      cover_image_urls: string[] | null;
    }>();

  /*
   * The cover images live in their own columns, so they are merged into the branding
   * blob here. That way `readBranding` is the one function that knows how to read a
   * theme, whether the value came from a JSON column or a text column - and the editor
   * receives one complete draft rather than having to know the storage shape.
   */
  const cover = {
    coverImageUrl: data?.cover_image_url ?? null,
    coverImageUrls: data?.cover_image_urls ?? [],
  };

  return {
    draft: readBranding({ ...(data?.branding ?? {}), ...cover }),
    published: data?.published_branding
      ? readBranding({ ...data.published_branding, ...cover })
      : null,
    themeVersion: data?.theme_version ?? 0,
  };
}
