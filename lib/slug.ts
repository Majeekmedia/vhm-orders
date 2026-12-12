/**
 * Business slug rules (FR-002).
 *
 * A slug is a **URL path segment** at launch (`order.vhm.ng/<slug>`), and it is
 * deliberately *also* a valid DNS label so the same value can become a subdomain
 * (`<slug>.order.vhm.ng`) or a custom domain later without a data migration.
 * These rules enforce the stricter of the two grammars, so no slug can be valid
 * as a path but invalid as a hostname.
 *
 * Rejection happens here, before anything reaches the database or the resolver.
 */

/**
 * Names that must never become a tenant slug.
 *
 * Two categories, and both matter:
 *
 * 1. **Infrastructure names** — used by the platform itself or by common
 *    conventions: `www`, `admin`, `api`, `mail`, `app`.
 * 2. **Existing VHM services** — `community` already hosts the property platform
 *    at `community.vhm.ng`. Even though tenants live under `order.vhm.ng`, a
 *    reserved list prevents a future flat-namespace mistake from hijacking it.
 *
 * This list is deliberately generous. Rejecting a slug costs a business owner ten
 * seconds; reclaiming a hostname from a paying tenant costs a support incident.
 */
export const RESERVED_SLUGS: readonly string[] = [
  // platform and infrastructure
  'www', 'admin', 'api', 'app', 'mail', 'email', 'smtp', 'imap', 'pop',
  'ftp', 'ssh', 'ns', 'ns1', 'ns2', 'dns', 'cdn', 'static', 'assets',
  'status', 'health', 'metrics', 'monitor', 'logs',
  // commercial and support
  'billing', 'payments', 'pay', 'invoice', 'support', 'help', 'docs',
  'sales', 'legal', 'privacy', 'terms', 'security', 'abuse',
  // existing and planned VHM services
  'community', 'villageheadmaster', 'vhm', 'orders', 'order', 'bookings',
  'booking', 'delivery', 'marketplace', 'auth', 'login', 'signin', 'signup',
  'register', 'account', 'dashboard', 'staff', 'manage', 'pos', 'kitchen',
  // platform routes that would shadow an app path
  't', 'api', 'webhooks', 'cron', 'internal', 'system', 'root',
  'test', 'staging', 'dev', 'demo', 'sandbox', 'beta', 'preview',
] as const;

/** The reserved set, for O(1) lookup. */
const RESERVED = new Set(RESERVED_SLUGS);

/**
 * Characters allowed in a slug: lowercase letters, digits and single hyphens.
 *
 * Uppercase is deliberately not allowed rather than lowercased silently. If a
 * user types `Joe's Bar`, we want the UI to show them the slug it will use, not
 * to quietly transform it into something they did not ask for.
 */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 40;

export interface SlugValidation {
  readonly valid: boolean;
  /** Machine-readable reason, safe to switch on. */
  readonly reason?:
    | 'empty'
    | 'too-short'
    | 'too-long'
    | 'invalid-characters'
    | 'leading-or-trailing-hyphen'
    | 'consecutive-hyphens'
    | 'numeric-only'
    | 'reserved';
  /** Human-readable explanation, suitable to show the business owner. */
  readonly message?: string;
}

/**
 * Validate a candidate slug.
 *
 * Returns a result rather than throwing, because this runs from form validation
 * where a rejected input is an expected outcome, not an exception.
 */
export function validateSlug(raw: string): SlugValidation {
  const slug = typeof raw === 'string' ? raw.trim() : '';

  if (slug === '') {
    return { valid: false, reason: 'empty', message: 'Enter a web address for your business.' };
  }
  if (slug.length < SLUG_MIN_LENGTH) {
    return {
      valid: false,
      reason: 'too-short',
      message: `Must be at least ${SLUG_MIN_LENGTH} characters.`,
    };
  }
  if (slug.length > SLUG_MAX_LENGTH) {
    return {
      valid: false,
      reason: 'too-long',
      message: `Must be ${SLUG_MAX_LENGTH} characters or fewer.`,
    };
  }
  if (slug.startsWith('-') || slug.endsWith('-')) {
    return {
      valid: false,
      reason: 'leading-or-trailing-hyphen',
      message: 'Cannot start or end with a hyphen.',
    };
  }
  if (slug.includes('--')) {
    return {
      valid: false,
      reason: 'consecutive-hyphens',
      message: 'Cannot contain two hyphens in a row.',
    };
  }
  if (!SLUG_PATTERN.test(slug)) {
    return {
      valid: false,
      reason: 'invalid-characters',
      message: 'Use only lowercase letters, numbers and single hyphens.',
    };
  }
  if (/^[0-9]+$/.test(slug)) {
    // A numeric-only slug is indistinguishable from an ID and invites
    // enumeration attempts. Also reads as a link shortener, not a business.
    return {
      valid: false,
      reason: 'numeric-only',
      message: 'Must contain at least one letter.',
    };
  }
  if (RESERVED.has(slug)) {
    return {
      valid: false,
      reason: 'reserved',
      message: 'That address is reserved by the platform. Try another.',
    };
  }

  return { valid: true };
}

/** Whether a slug is reserved. Case-insensitive, since DNS labels are. */
export function isReservedSlug(slug: string): boolean {
  return RESERVED.has(slug.trim().toLowerCase());
}

/**
 * Convert a business name into a candidate slug.
 *
 * This is a *suggestion* for the form, never an authority — the result must still
 * pass `validateSlug()` and a uniqueness check against the database.
 */
export function suggestSlug(businessName: string): string {
  const base = businessName
    .normalize('NFKD')
    // Strip combining marks so "Café" becomes "cafe" rather than being rejected.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');

  return base;
}
