/**
 * Branding: validation, draft/publish semantics, and menu layout (FR-007, FR-008).
 *
 * ## Why draft and published are separate columns
 *
 * An owner editing their theme will, at some point, save something half-finished —
 * a colour picked but the logo not yet uploaded, a tagline typed and then thought
 * about again. If saving wrote straight to the live field, every half-finished save
 * would be visible to customers mid-edit.
 *
 * So `branding` is the **draft** and `published_branding` is what customers see.
 * `lookupTenant` reads `published_branding` and falls back to `branding` only when
 * nothing has been published yet. Editing changes nothing for customers until the
 * owner presses Publish.
 *
 * This module is deliberately pure: it takes a JSON blob and returns a validated
 * theme or a list of problems. It does not touch the database, which makes every
 * rule unit-testable without a live connection.
 *
 * ## Why colours are validated as hex
 *
 * Branding values are interpolated into CSS custom properties. If the stored value
 * were free text, `primaryColor: "red; background-image: url(https://evil/...)"`
 * becomes arbitrary CSS in every customer's browser — a real injection surface, not
 * a theoretical one. Accepting only `#rrggbb` closes it.
 */

import { isValidPhoneNumber } from './phone';

/**
 * The three menu layouts an owner chooses between (FR-008): grid, list or gallery.
 *
 * `list` is the DEFAULT (client decision 2026-12-24) and carries NO photos - just a
 * name, a description and a price, like the printed menu on the wall. The reason is
 * realism: many restaurants and bars never upload dish photos, and every photo layout
 * shows a monogram tile in the gap. Text-only list is the honest default for those
 * menus; grid and gallery remain the photo-forward options.
 *
 * `featured` was an earlier name for the gallery layout and is still read from
 * stored rows (see `normaliseLayout`) so a theme saved before the rename keeps
 * rendering correctly.
 */
export const MENU_LAYOUTS = ['grid', 'list', 'gallery'] as const;
export type MenuLayout = (typeof MENU_LAYOUTS)[number];

export const LAYOUT_LABELS: Record<MenuLayout, string> = {
  grid: 'Grid - image tiles in two columns, best for menus with photos',
  list: 'List - text only, no photos: names, descriptions and prices like a printed menu',
  gallery: 'Gallery - a large photo card of each dish, one after another',
};

/**
 * Normalise a stored layout value to one of the three current names.
 *
 * `featured` was the old name of the gallery layout; a row written before the rename
 * maps forward rather than silently falling back to the default. Anything else is
 * not a layout and returns null, so the caller decides whether to use its own default.
 */
export function normaliseLayout(value: unknown): MenuLayout | null {
  if (value === 'featured') return 'gallery';
  return typeof value === 'string' && (MENU_LAYOUTS as readonly string[]).includes(value)
    ? (value as MenuLayout)
    : null;
}

/**
 * The layout a customer actually sees for one venue (FR-008).
 *
 * FR-008: the layout is "set at business level with optional per-venue override". A
 * venue's `theme_override` blob may carry a `menuLayout`; when it names a real layout it
 * wins, otherwise the business setting applies. An unknown or missing override is
 * ignored rather than breaking the theme - the business-level setting is always a
 * valid answer.
 */
export function resolveMenuLayout(
  businessLayout: MenuLayout,
  venueOverride: Record<string, unknown> | null | undefined,
): MenuLayout {
  const override = normaliseLayout(venueOverride?.['menuLayout']);
  return override ?? businessLayout;
}

export interface BrandingDraft {
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly tagline: string;
  readonly logoUrl: string | null;
  readonly menuLayout: MenuLayout;
  /**
   * The hero photo, shown behind the business name on the customer menu (FR-007).
   *
   * Stored in its own column rather than in the branding blob because it is rendered as
   * a background, and a column with a CHECK constraint is where "must be https" can be
   * made impossible rather than merely discouraged.
   */
  readonly coverImageUrl: string | null;
  /** Extra hero slides after the cover. Empty means a single-photo hero. */
  readonly coverImageUrls: readonly string[];
  /** A short description of the business shown on its customer site (FR-007). */
  readonly aboutText: string;
  /**
   * Opening hours as the owner writes them (FR-007).
   *
   * Free text on purpose: a full structured weekly schedule is a different feature
   * (per-day open/close, holidays, timezone handling) that the requirement does not
   * ask for. What a guest needs is "when are you open", and the owner already knows
   * how to write that.
   */
  readonly openingHours: string;
  /** A phone number customers can call; null when the owner left it blank (FR-007). */
  readonly contactPhone: string | null;
  /** https links to the business's social profiles, in the order shown (FR-007). */
  readonly socialLinks: readonly string[];
}

export const DEFAULT_BRANDING: BrandingDraft = {
  primaryColor: '#0f172a',
  secondaryColor: '#334155',
  tagline: '',
  logoUrl: null,
  menuLayout: 'list',
  coverImageUrl: null,
  coverImageUrls: [],
  aboutText: '',
  openingHours: '',
  contactPhone: null,
  socialLinks: [],
};

export const TAGLINE_MAX = 120;
export const LOGO_URL_MAX = 500;
export const COVER_URL_MAX = 500;
export const ABOUT_TEXT_MAX = 800;
export const OPENING_HOURS_MAX = 200;
export const SOCIAL_URL_MAX = 300;

/** Enough to cover the common platforms without turning the block into a directory. */
export const MAX_SOCIAL_LINKS = 5;

/** A hero is a slideshow, so there is a ceiling. Five is plenty and keeps the page light. */
export const MAX_COVER_IMAGES = 5;

const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

export interface BrandingValidation {
  readonly valid: boolean;
  /** Field name → human-readable problem, so the form can mark the right input. */
  readonly errors: Readonly<Record<string, string>>;
  readonly value: BrandingDraft;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Read whatever is stored in the database into a complete, safe theme.
 *
 * Never throws. A row written by older code, or hand-edited in the database, must
 * still render — with defaults for anything unusable. The customer site depending on
 * this must not be able to be broken by one bad column value.
 */
export function readBranding(raw: Record<string, unknown> | null | undefined): BrandingDraft {
  if (!raw) return DEFAULT_BRANDING;

  const primary = asString(raw['primaryColor']);
  const secondary = asString(raw['secondaryColor']);
  const layout = asString(raw['menuLayout']);
  const logo = asString(raw['logoUrl']);

  /*
   * Cover images live in their own columns, but are read HERE so every caller gets a
   * complete draft from one function. The caller passes `{ ...branding, coverImageUrl,
   * coverImageUrls }`; a missing key reads as null or empty and is simply not offered.
   */
  const cover = asString(raw['coverImageUrl']);
  const coverList = Array.isArray(raw['coverImageUrls'])
    ? (raw['coverImageUrls'] as unknown[])
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter((entry) => isSafeLogoUrl(entry))
        .slice(0, MAX_COVER_IMAGES - 1)
    : [];

  const rawSocial = Array.isArray(raw['socialLinks'])
    ? (raw['socialLinks'] as unknown[]).filter((entry): entry is string => typeof entry === 'string')
    : [];
  const socialLinks = rawSocial
    .map((entry) => entry.trim())
    .filter((entry) => isSafeSocialUrl(entry))
    .slice(0, MAX_SOCIAL_LINKS);

  const phone = asString(raw['contactPhone']);

  return {
    primaryColor: HEX_COLOUR.test(primary) ? primary.toLowerCase() : DEFAULT_BRANDING.primaryColor,
    secondaryColor: HEX_COLOUR.test(secondary)
      ? secondary.toLowerCase()
      : DEFAULT_BRANDING.secondaryColor,
    tagline: asString(raw['tagline']).slice(0, TAGLINE_MAX),
    logoUrl: isSafeLogoUrl(logo) ? logo : null,
    menuLayout: normaliseLayout(raw['menuLayout']) ?? DEFAULT_BRANDING.menuLayout,
    coverImageUrl: isSafeLogoUrl(cover) ? cover : null,
    coverImageUrls: coverList,
    aboutText: asString(raw['aboutText']).slice(0, ABOUT_TEXT_MAX),
    openingHours: asString(raw['openingHours']).slice(0, OPENING_HOURS_MAX),
    contactPhone: isValidPhoneNumber(phone) ? phone : null,
    socialLinks,
  };
}

/**
 * A logo URL must be https or a root-relative path.
 *
 * `javascript:` in an `<img src>` is a well-known injection, and `data:` URLs can
 * carry an SVG with script in it. Only two shapes are allowed, both of which are
 * inert in an image context.
 */
export function isSafeLogoUrl(value: string): boolean {
  if (value === '') return false;
  if (value.startsWith('/')) {
    // Reject protocol-relative `//host` — that is an external URL in disguise.
    return !value.startsWith('//');
  }
  return /^https:\/\/[^\s]+$/i.test(value);
}

/**
 * A social profile link must be an absolute https URL (FR-007).
 *
 * Unlike a logo, a social link is followed by a guest, so `javascript:` would be an
 * XSS vector in an `<a href>` as well as unusable. A root-relative path is also refused
 * here: a social profile is on another site, and `/foo` would silently point a guest
 * back into this tenant's own pages and look like a broken link. Only https is allowed.
 */
export function isSafeSocialUrl(value: string): boolean {
  if (value === '') return false;
  if (value.length > SOCIAL_URL_MAX) return false;
  if (!/^https:\/\//i.test(value)) return false;
  if (/\s/.test(value)) return false;
  /*
   * Reject a URL with no host. `https://` alone passes the prefix test above and would
   * render an anchor that goes nowhere, so a host is required.
   */
  return /^https:\/\/[^/?#\s]+(\/[^\s]*)?$/i.test(value);
}

export interface ValidateBrandingOptions {
  /**
   * Colour contrast floor for the tagline against the primary background.
   *
   * Default 3.0 — the WCAG AA threshold for large text, which is what a tagline in
   * a coloured header is. Set to 0 to disable.
   */
  readonly minContrast?: number;
}

/**
 * Validate a branding submission.
 *
 * Returns every problem at once, keyed by field, so the form can mark each bad input
 * rather than making the owner resubmit to discover the next issue.
 */
export function validateBranding(
  input: Record<string, unknown>,
  options: ValidateBrandingOptions = {},
): BrandingValidation {
  const errors: Record<string, string> = {};

  const primary = asString(input['primaryColor']);
  const secondary = asString(input['secondaryColor']);
  const tagline = asString(input['tagline']);
  const logo = asString(input['logoUrl']);
  const layout = asString(input['menuLayout']);

  /*
   * Cover images arrive as one string per line from a textarea, which is the least
   * fiddly control for pasting a handful of URLs. Blank lines are dropped rather than
   * reported: a trailing newline is not an error the owner should have to fix.
   */
  const coverRaw = Array.isArray(input['coverImageUrls'])
    ? (input['coverImageUrls'] as unknown[]).filter(
        (entry): entry is string => typeof entry === 'string',
      )
    : asString(input['coverImageUrls']).split(/\r?\n/);
  const coverList = coverRaw.map((entry) => entry.trim()).filter((entry) => entry !== '');

  // Two ways a value can arrive: an array (from a test or a future JSON request) or
  // one-per-line text from the textarea the owner actually types into.
  const socialRaw = Array.isArray(input['socialLinks'])
    ? (input['socialLinks'] as unknown[]).filter((entry): entry is string => typeof entry === 'string')
    : asString(input['socialLinks']).split(/\r?\n/);
  const socialList = socialRaw.map((entry) => entry.trim()).filter((entry) => entry !== '');

  const aboutText = asString(input['aboutText']);
  const openingHours = asString(input['openingHours']);
  const contactPhone = asString(input['contactPhone']);

  if (!HEX_COLOUR.test(primary)) {
    errors['primaryColor'] = 'Primary colour must be a hex colour such as #1d4ed8.';
  }
  if (!HEX_COLOUR.test(secondary)) {
    errors['secondaryColor'] = 'Secondary colour must be a hex colour such as #334155.';
  }
  if (tagline.length > TAGLINE_MAX) {
    errors['tagline'] = `Tagline must be ${TAGLINE_MAX} characters or fewer.`;
  }
  if (logo !== '' && !isSafeLogoUrl(logo)) {
    errors['logoUrl'] = 'Logo must be an https:// address or a path starting with /.';
  }
  if (logo.length > LOGO_URL_MAX) {
    errors['logoUrl'] = `Logo address must be ${LOGO_URL_MAX} characters or fewer.`;
  }
  if (layout !== '' && normaliseLayout(layout) === null) {
    errors['menuLayout'] = 'Choose one of the three menu layouts: grid, list or gallery.';
  }

  /*
   * The first cover is the hero's opening slide, so it is the same safety rule as a logo:
   * https or root-relative only. The rest are optional extra slides.
   */
  const cover = coverList[0] ?? '';
  if (cover !== '' && !isSafeLogoUrl(cover)) {
    errors['coverImageUrls'] = 'A photo address must be https:// or a path starting with /.';
  }
  if (coverList.length > MAX_COVER_IMAGES) {
    errors['coverImageUrls'] = `Use at most ${MAX_COVER_IMAGES} photos.`;
  }
  const badCover = coverList.find((entry) => !isSafeLogoUrl(entry));
  if (badCover !== undefined && errors['coverImageUrls'] === undefined) {
    errors['coverImageUrls'] = `\"${badCover.slice(0, 60)}\" is not a usable address. Use https:// or a path starting with /.`;
  }
  const longCover = coverList.find((entry) => entry.length > COVER_URL_MAX);
  if (longCover !== undefined) {
    errors['coverImageUrls'] = `Each photo address must be ${COVER_URL_MAX} characters or fewer.`;
  }

  /*
   * The four fields FR-007 names that were previously missing. Each is optional: a
   * business with no about text or opening hours is a normal, valid theme, not an
   * error the owner has to fix before they can publish.
   */
  if (aboutText.length > ABOUT_TEXT_MAX) {
    errors['aboutText'] = `About text must be ${ABOUT_TEXT_MAX} characters or fewer.`;
  }
  if (openingHours.length > OPENING_HOURS_MAX) {
    errors['openingHours'] = `Opening hours must be ${OPENING_HOURS_MAX} characters or fewer.`;
  }
  if (contactPhone !== '' && !isValidPhoneNumber(contactPhone)) {
    errors['contactPhone'] = 'Enter a phone number customers can call, or leave it blank.';
  }
  if (socialList.length > MAX_SOCIAL_LINKS) {
    errors['socialLinks'] = `Use at most ${MAX_SOCIAL_LINKS} social links.`;
  }
  const badSocial = socialList.find((entry) => !isSafeSocialUrl(entry));
  if (badSocial !== undefined && errors['socialLinks'] === undefined) {
    errors['socialLinks'] = `"${badSocial.slice(0, 60)}" is not a usable link. Use a full https:// address.`;
  }

  // Contrast is a warning-shaped rule, not a blocker, when the owner has deliberately
  // chosen a pale palette. It only fires when a tagline is actually set, because an
  // empty tagline renders nothing.
  const minContrast = options.minContrast ?? 3;
  if (
    tagline !== '' &&
    HEX_COLOUR.test(primary) &&
    HEX_COLOUR.test(secondary) &&
    minContrast > 0
  ) {
    // The tagline is drawn in `secondaryColor` on a `primaryColor` header, so that
    // is the pair that must be readable.
    const ratio = contrastRatio(secondary, primary);
    if (ratio < minContrast) {
      errors['secondaryColor'] =
        `Text on the header would be hard to read (contrast ${ratio.toFixed(1)}:1, needs ${minContrast}:1). Pick a lighter or darker colour.`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: {
      primaryColor: primary.toLowerCase(),
      secondaryColor: secondary.toLowerCase(),
      tagline,
      logoUrl: logo === '' ? null : logo,
      menuLayout: normaliseLayout(layout) ?? DEFAULT_BRANDING.menuLayout,
      coverImageUrl: cover === '' ? null : cover,
      coverImageUrls: coverList.slice(1, MAX_COVER_IMAGES),
      aboutText,
      openingHours,
      contactPhone: contactPhone === '' ? null : contactPhone,
      socialLinks: socialList.slice(0, MAX_SOCIAL_LINKS),
    },
  };
}

/** Relative luminance per WCAG 2.1, used for the contrast check. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = channels as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  if (!HEX_COLOUR.test(a) || !HEX_COLOUR.test(b)) return 21;
  const la = luminance(a);
  const lb = luminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * What a publish does to the business row.
 *
 * Publishing copies the draft into the published field and increments
 * `theme_version`. The version exists so a cached customer page can tell whether its
 * theme is stale without comparing the whole blob.
 *
 * Returned as a plain object rather than executed here, so the decision is testable
 * and the I/O stays in the action.
 */
export function planPublish(
  draft: Record<string, unknown>,
  currentVersion: number,
): { branding: BrandingDraft; themeVersion: number } {
  return {
    // Re-validated on publish, not just on save. A draft could have been written
    // before a rule tightened, or edited directly in the database.
    branding: readBranding(draft),
    themeVersion: currentVersion + 1,
  };
}
