/**
 * Reading the published theme for the customer site (FR-007).
 *
 * ## Why this exists next to `lib/branding.ts`
 *
 * `lib/branding.ts` knows how to validate and store a theme. The customer loaders
 * (landing page, venue page, QR menu) each need the same small subset: the colours
 * and hero images, plus the four content fields FR-007 added - about text, opening
 * hours, contact phone and social links.
 *
 * The subset was being re-implemented per loader, and each copy is a place a rule
 * (hex colour, https-only social URL, phone validity) can drift. One reader means
 * one place where an unsafe value is dropped before it reaches a page.
 *
 * ## Defensive on purpose
 *
 * The value comes from a JSON column that could have been written by older code or
 * hand-edited. Every field is narrowed and an unusable value is *dropped*, never
 * rendered: a hostile social URL is not a broken link, it is an `<a href>` injection.
 */

import { isSafeSocialUrl } from './branding';
import { isValidPhoneNumber } from './phone';

/** The customer-facing theme subset shared by every storefront loader. */
export interface PublishedTheme {
  readonly tagline: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly aboutText: string;
  readonly openingHours: string;
  readonly contactPhone: string | null;
  readonly socialLinks: readonly string[];
}

const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
const SOCIAL_MAX = 5;

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Read the customer-facing theme from a branding blob.
 *
 * Accepts whatever `published_branding` holds and never throws. Missing or unusable
 * values become empty/null so the page simply omits that section rather than
 * rendering a broken or dangerous one.
 */
export function readPublishedTheme(branding: Record<string, unknown> | null | undefined): PublishedTheme {
  const source = branding ?? {};

  const primary = asString(source['primaryColor']);
  const secondary = asString(source['secondaryColor']);

  const rawSocial = Array.isArray(source['socialLinks'])
    ? (source['socialLinks'] as unknown[]).filter((entry): entry is string => typeof entry === 'string')
    : [];

  const phone = asString(source['contactPhone']);

  return {
    tagline: asString(source['tagline']),
    primaryColor: HEX_COLOUR.test(primary) ? primary : '#0f172a',
    secondaryColor: HEX_COLOUR.test(secondary) ? secondary : '#334155',
    aboutText: asString(source['aboutText']),
    openingHours: asString(source['openingHours']),
    contactPhone: isValidPhoneNumber(phone) ? phone : null,
    socialLinks: rawSocial
      .map((entry) => entry.trim())
      .filter((entry) => isSafeSocialUrl(entry))
      .slice(0, SOCIAL_MAX),
  };
}

/** True when the business has set anything that belongs in the info block. */
export function hasBusinessInfo(theme: PublishedTheme): boolean {
  return (
    theme.aboutText !== '' ||
    theme.openingHours !== '' ||
    theme.contactPhone !== null ||
    theme.socialLinks.length > 0
  );
}
