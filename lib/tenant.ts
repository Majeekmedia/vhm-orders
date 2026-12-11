/**
 * Tenant resolution from the request host.
 *
 * This is the most security-sensitive function in the application. Every
 * authorisation decision downstream trusts the `businessId` produced here, so a
 * mistake in this file is a cross-tenant data breach, not a cosmetic bug.
 *
 * Design rules encoded below:
 *
 * 1. **Host header only.** Never a query parameter, never a cookie, never a body
 *    field. Those are attacker-controlled in ways the Host header is not (and the
 *    Host header itself is validated against our own domain).
 * 2. **No default tenant.** An unrecognised host resolves to `null`. A silent
 *    fallback to "the first business" is exactly how one tenant sees another's
 *    orders.
 * 3. **Exact label match.** `evil-zema.order.vhm.ng` must not resolve to `zema`.
 *    We compare full labels, not substrings.
 * 4. **Storefronts only.** Tenant sites live under `<slug>.order.vhm.ng`. The
 *    platform console lives at `admin.order.vhm.ng`, which is a reserved slug and
 *    therefore never a tenant.
 */

import { isReservedSlug, validateSlug } from './slug';

/** What kind of surface a host maps to. */
export type HostKind =
  | 'tenant'      // <slug>.order.vhm.ng — a business's customer site
  | 'platform'    // admin.order.vhm.ng — super admin console
  | 'marketing'   // www.vhm.ng, vhm.ng — public landing
  | 'unknown';    // anything else — must 404

export interface ResolvedHost {
  readonly kind: HostKind;
  /** Present only when `kind === 'tenant'`. */
  readonly slug?: string;
  /** The normalised host actually matched, for logging. */
  readonly host: string;
}

export interface ResolveOptions {
  /** Tenant namespace root, e.g. `order.vhm.ng`. */
  readonly baseDomain: string;
  /** Marketing hosts, e.g. `['vhm.ng', 'www.vhm.ng', 'villageheadmaster.ng']`. */
  readonly marketingHosts?: readonly string[];
  /** Sub-label reserved for the platform console, default `admin`. */
  readonly platformLabel?: string;
  /** Extra hosts treated as local development, e.g. `localhost`. */
  readonly devHosts?: readonly string[];
}

/**
 * Hosts that serve the orders platform's own marketing page.
 *
 * Deliberately does NOT include `vhm.ng` or `www.vhm.ng`. Those belong to the
 * company's general landing page, which promotes Village Headmaster as a whole
 * rather than this ordering platform, and they are already live on a different
 * deployment. Claiming them here would silently replace that page.
 *
 * The orders platform owns only its own namespace.
 */
const DEFAULT_MARKETING_HOSTS = [
  'order.vhm.ng',
  'www.order.vhm.ng',
  'villageheadmaster.ng',
  'www.villageheadmaster.ng',
];

const DEFAULT_DEV_HOSTS = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'];

/**
 * Strip a port and trailing dot, lowercase, and drop a trailing root label.
 *
 * `Zema.Order.VHM.ng.:3000` → `zema.order.vhm.ng`
 */
export function normaliseHost(rawHost: string | null | undefined): string {
  if (typeof rawHost !== 'string') return '';
  let host = rawHost.trim().toLowerCase();

  // IPv6 literal in brackets: [::1]:3000
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end !== -1) {
      const literal = host.slice(0, end + 1);
      return literal;
    }
  }

  // Strip :port
  const colon = host.indexOf(':');
  if (colon !== -1) host = host.slice(0, colon);

  // Strip trailing dot (fully-qualified form)
  if (host.endsWith('.')) host = host.slice(0, -1);

  return host;
}

/**
 * Resolve a host header to a surface and, for tenant hosts, a slug.
 *
 * Pure and synchronous: no database access, so it can be unit-tested exhaustively
 * and cannot be slow in middleware.
 */
export function resolveHost(
  rawHost: string | null | undefined,
  options: ResolveOptions,
): ResolvedHost {
  const host = normaliseHost(rawHost);
  const baseDomain = normaliseHost(options.baseDomain);
  const marketingHosts = (options.marketingHosts ?? DEFAULT_MARKETING_HOSTS).map(normaliseHost);
  const devHosts = (options.devHosts ?? DEFAULT_DEV_HOSTS).map(normaliseHost);
  const platformLabel = (options.platformLabel ?? 'admin').toLowerCase();

  if (host === '') return { kind: 'unknown', host };

  // Local development. Treated as marketing so the app is usable without DNS,
  // and deliberately NOT as a tenant — there is no tenant on `localhost`.
  if (devHosts.includes(host)) {
    return { kind: 'marketing', host };
  }

  if (marketingHosts.includes(host)) {
    return { kind: 'marketing', host };
  }

  // The orders namespace root itself is the platform's landing page.
  // `order.vhm.ng` must resolve to marketing, not to an unknown host.
  if (baseDomain !== '' && host === baseDomain) {
    return { kind: 'marketing', host };
  }

  if (baseDomain === '') return { kind: 'unknown', host };

  // The tenant namespace must be the host, or a suffix preceded by a dot.
  // `evilorder.vhm.ng` must not match `order.vhm.ng`.
  const suffix = `.${baseDomain}`;
  if (!host.endsWith(suffix)) {
    return { kind: 'unknown', host };
  }

  const label = host.slice(0, -suffix.length);

  // More than one label deep (`a.b.order.vhm.ng`) is not a tenant site. Rejecting
  // this prevents `zema.evil.order.vhm.ng`-style confusion during debugging.
  if (label === '' || label.includes('.')) {
    return { kind: 'unknown', host };
  }

  if (label === platformLabel) {
    return { kind: 'platform', host };
  }

  // A reserved label is never a tenant, even if a row somehow exists for it.
  if (isReservedSlug(label)) {
    return { kind: 'unknown', host };
  }

  // Must be a structurally valid slug, and uniquely identify one business.
  if (!validateSlug(label).valid) {
    return { kind: 'unknown', host };
  }

  return { kind: 'tenant', slug: label, host };
}

/** Build the canonical public URL for a tenant slug. */
export function tenantUrl(slug: string, baseDomain: string, path = '/'): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `https://${slug}.${normaliseHost(baseDomain)}${suffix}`;
}
