/**
 * The customer storefront's design system.
 *
 * ## Why this is not globals.css
 *
 * The console uses OUR tokens: one palette, one font, because it is our product. The
 * customer menu belongs to the BUSINESS (FR-007): its colours, its logo, its photos.
 * So the customer surface derives its theme at request time from the business's
 * published branding, and passes it down as CSS custom properties.
 *
 * Only two things are ours: the typography and the spacing scale. Everything coloured
 * belongs to the tenant.
 *
 * ## Why the values are computed rather than stored
 *
 * A business picks two colours: a primary (its brand) and a secondary. Everything else
 * the surface needs - a readable text colour on that primary, a soft tint for section
 * backgrounds, a border colour, a hover state - is DERIVED. That means an owner who picks
 * an unusual colour still gets a page that reads correctly, rather than a wall of
 * unreadable text. See design.md -> Visual design.
 *
 * ## Security
 *
 * Every value here is a hex colour that has been validated, or a number. Nothing from
 * the database is interpolated as raw CSS. That is the rule from design.md,
 * "Rejected: custom CSS or a page builder per business".
 */

/** A hex colour, already validated by the caller. */
type Hex = string;

export interface StorefrontTheme {
  /** The business's brand colour. Header, primary buttons, active tabs. */
  readonly primary: Hex;
  /** The business's second brand colour. Accents, highlights, price emphasis. */
  readonly accent: Hex;
  /** Text colour that is readable ON the primary. White or near-black, chosen by contrast. */
  readonly onPrimary: Hex;
  /** A very light tint of the primary, for section backgrounds. */
  readonly tint: Hex;
  /**
   * The pale inactive chip: the primary mixed most of the way toward the canvas.
   *
   * Separate from `tint` because a chip sits ON the cream canvas rather than on white,
   * so mixing toward the canvas keeps it warm. Measured from the reference design, where
   * the inactive chip reads `#e4dfd2` against the `#f8f3eb` page.
   */
  readonly chip: Hex;
  /** Border colour derived from the primary at low opacity. */
  readonly border: Hex;
  /** Warm neutral page background. Photography sits on this, so it is not white. */
  readonly canvas: Hex;
  /** Card surface. */
  readonly surface: Hex;
  /** Body text. Warm near-black, not pure #000, which looks harsh on a photo page. */
  readonly text: Hex;
  /** Secondary text: descriptions, meta. */
  readonly textMuted: Hex;
  /** The three hero slides, in order. Empty means no hero gallery. */
  readonly heroImages: readonly string[];
}

const WHITE = '#ffffff';
/**
 * The warm ink used for body text.
 *
 * Not pure black: on a cream page pure black reads as hardware, not as print. Chosen to
 * match the reference design's measured `#1e160c`.
 */
const NEAR_BLACK = '#1e160c';

/**
 * The default surfaces: a warm cream page with a slightly darker sheet.
 *
 * These are SURFACE decisions, not brand decisions - they are the same for every business
 * so the storefront reads as paper rather than as a white form. A tenant's own colours
 * drive `primary`/`accent`; nothing here needs to match them, which is why this stays a
 * single fixed default rather than a derived value.
 */
const DEFAULT_CANVAS = '#f8f3eb';
const DEFAULT_SURFACE = '#f7f2e8';

/** Parse #rrggbb into channels. Returns null for anything else. */
function channels(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return null;
  return [
    Number.parseInt(match[1]!, 16),
    Number.parseInt(match[2]!, 16),
    Number.parseInt(match[3]!, 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g)
    .toString(16)
    .padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

/**
 * WCAG relative luminance. Used to decide whether text on a colour should be white or
 * near-black - the single most common way a themed page becomes unreadable.
 */
export function relativeLuminance(hex: string): number {
  const rgb = channels(hex);
  if (!rgb) return 0;

  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The readable text colour on a given background.
 *
 * White on anything reasonably dark, near-black on anything light. This is what stops a
 * business with a pale yellow brand from rendering white text on it that nobody can read.
 */
export function readableOn(background: string): string {
  return contrastRatio(background, WHITE) >= contrastRatio(background, NEAR_BLACK)
    ? WHITE
    : NEAR_BLACK;
}

/** Mix a colour toward white by `amount` (0 to 1). */
function tint(hex: string, amount: number): string {
  const rgb = channels(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb;
  return toHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
}

/**
 * Mix `a` toward `b` by `amount` (0 to 1).
 *
 * Used to make the inactive chip: the brand colour pulled almost all the way to the
 * canvas, so the chip reads as a quiet version of the brand on cream rather than a
 * grey that belongs to no palette.
 */
function mix(a: string, b: string, amount: number): string {
  const ca = channels(a);
  const cb = channels(b);
  if (!ca || !cb) return a;
  return toHex(
    ca[0] + (cb[0] - ca[0]) * amount,
    ca[1] + (cb[1] - ca[1]) * amount,
    ca[2] + (cb[2] - ca[2]) * amount,
  );
}

/** Only https or a root-relative path. A javascript: src is a classic injection. */
export function isSafeImageUrl(url: string): boolean {
  return /^https:\/\//.test(url) || url.startsWith('/');
}

export interface ThemeInput {
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly coverImageUrl: string | null;
  readonly coverImageUrls: readonly string[];
  /**
   * Optional surface overrides, already validated as `#rrggbb`.
   *
   * Absent means use the engine's cream default. A caller that needs a different page
   * colour (a themed preview, a future per-business layout) passes it here rather than
   * forking the whole theme; anything that is not a valid hex falls back to the default.
   */
  readonly canvas?: string;
  readonly surface?: string;
  readonly text?: string;
}

/**
 * Build the surface theme from a business's published branding.
 *
 * Defaults are the design-system palette for Restaurant/Food Service, so a business that
 * has published nothing still looks deliberate rather than unfinished.
 */
export function buildStorefrontTheme(input: ThemeInput): StorefrontTheme {
  const hex = /^#[0-9a-fA-F]{6}$/;

  const primary = hex.test(input.primaryColor) ? input.primaryColor.toLowerCase() : '#dc2626';
  const accent = hex.test(input.secondaryColor) ? input.secondaryColor.toLowerCase() : '#a16207';

  /*
   * Surface overrides are accepted only when they are a valid hex, for the same reason
   * the two brand colours are: nothing from the database reaches CSS unvalidated.
   */
  const pick = (value: string | undefined, fallback: string): string =>
    value !== undefined && hex.test(value) ? value.toLowerCase() : fallback;

  const canvas = pick(input.canvas, DEFAULT_CANVAS);
  const surface = pick(input.surface, DEFAULT_SURFACE);
  const text = pick(input.text, NEAR_BLACK);

  /*
   * The hero list: the cover first (it is "the business's photo"), then any extras.
   * De-duplicated and filtered, so a URL can never appear twice in the slideshow.
   */
  const heroImages = [input.coverImageUrl, ...input.coverImageUrls]
    .filter((url): url is string => typeof url === 'string' && isSafeImageUrl(url))
    .filter((url, index, all) => all.indexOf(url) === index);

  return {
    primary,
    accent,
    onPrimary: readableOn(primary),
    /*
     * 0.92 is a very light wash, not a solid colour: section backgrounds must stay
     * quiet enough that food photography is the loudest thing on the page.
     */
    tint: tint(primary, 0.92),
    /*
     * The inactive chip: the brand colour pulled 88% toward the CANVAS (not white), so
     * it picks up the cream and stays in the palette. Measured against the reference's
     * `#e4dfd2` chip on `#f8f3eb` cream.
     */
    chip: mix(primary, canvas, 0.88),
    border: tint(primary, 0.78),
    canvas,
    surface,
    text,
    /*
     * Muted text is the INK pulled 32% toward the canvas, not a darkened primary.
     *
     * Deriving it from the brand broke for light brands: a pale yellow primary darkened
     * 45% is still a mid-yellow, which fails AA on cream. Mixing the ink toward the
     * canvas guarantees a reading colour whatever the brand colour is, and keeps it in
     * the same warm family as the page.
     */
    textMuted: mix(text, canvas, 0.32),
    heroImages,
  };
}

/** The theme as CSS custom properties, ready to put on a container. */
export function themeToCssVars(theme: StorefrontTheme): React.CSSProperties {
  return {
    ['--sf-primary' as string]: theme.primary,
    ['--sf-accent' as string]: theme.accent,
    ['--sf-on-primary' as string]: theme.onPrimary,
    ['--sf-tint' as string]: theme.tint,
    ['--sf-chip' as string]: theme.chip,
    ['--sf-border' as string]: theme.border,
    ['--sf-canvas' as string]: theme.canvas,
    ['--sf-surface' as string]: theme.surface,
    ['--sf-text' as string]: theme.text,
    ['--sf-text-muted' as string]: theme.textMuted,
  };
}
