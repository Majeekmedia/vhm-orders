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

/** The three layouts an owner may choose between (FR-008). */
export const MENU_LAYOUTS = ['grid', 'list', 'featured'] as const;
export type MenuLayout = (typeof MENU_LAYOUTS)[number];

export const LAYOUT_LABELS: Record<MenuLayout, string> = {
  grid: 'Grid — image tiles, best for restaurants with photos',
  list: 'List — compact rows, best for long menus and bars',
  featured: 'Featured — large hero item, then a list',
};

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
}

export const DEFAULT_BRANDING: BrandingDraft = {
  primaryColor: '#0f172a',
  secondaryColor: '#334155',
  tagline: '',
  logoUrl: null,
  menuLayout: 'grid',
  coverImageUrl: null,
  coverImageUrls: [],
};

export const TAGLINE_MAX = 120;
export const LOGO_URL_MAX = 500;
export const COVER_URL_MAX = 500;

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

  return {
    primaryColor: HEX_COLOUR.test(primary) ? primary.toLowerCase() : DEFAULT_BRANDING.primaryColor,
    secondaryColor: HEX_COLOUR.test(secondary)
      ? secondary.toLowerCase()
      : DEFAULT_BRANDING.secondaryColor,
    tagline: asString(raw['tagline']).slice(0, TAGLINE_MAX),
    logoUrl: isSafeLogoUrl(logo) ? logo : null,
    menuLayout: (MENU_LAYOUTS as readonly string[]).includes(layout)
      ? (layout as MenuLayout)
      : DEFAULT_BRANDING.menuLayout,
    coverImageUrl: isSafeLogoUrl(cover) ? cover : null,
    coverImageUrls: coverList,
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
  if (layout !== '' && !(MENU_LAYOUTS as readonly string[]).includes(layout)) {
    errors['menuLayout'] = 'Choose one of the three menu layouts.';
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
      menuLayout: (MENU_LAYOUTS as readonly string[]).includes(layout)
        ? (layout as MenuLayout)
        : DEFAULT_BRANDING.menuLayout,
      coverImageUrl: cover === '' ? null : cover,
      coverImageUrls: coverList.slice(1, MAX_COVER_IMAGES),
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
