/**
 * Tenant resolution.
 *
 * This is the most security-sensitive module in the application. Every
 * authorisation decision downstream trusts the `businessId` produced here, so a
 * mistake in this file is a cross-tenant data breach, not a cosmetic bug.
 *
 * Two resolution strategies are supported, and both are active:
 *
 * **Host-based** (`resolveHost`) — `<slug>.order.vhm.ng`, or a custom domain later.
 * **Path-based** (`resolvePath`) — `order.vhm.ng/<slug>`, the canonical form at
 * launch, because it needs zero DNS work per tenant.
 *
 * Design rules encoded below:
 *
 * 1. **Only the host and the path.** Never a query parameter, never a cookie,
 *    never a body field. Parsed input is validated against a strict grammar.
 * 2. **No default tenant.** Anything unrecognised resolves to `unknown`. A silent
 *    fallback to "the first business" is exactly how one tenant sees another's
 *    orders.
 * 3. **Exact match.** `evil-zema.order.vhm.ng` must not resolve to `zema`, and
 *    `/zema-extra` must not resolve to `/zema`. Full segment comparison, never
 *    substring or prefix matching.
 * 4. **Reserved words are dead ends on both strategies.** A path segment that is a
 *    reserved word can never become a tenant, so a slug cannot shadow `/admin` or
 *    `/api` and a future route cannot be captured by an existing business.
 */

import { isReservedSlug, validateSlug } from './slug';

/** What kind of surface a request maps to. */
export type HostKind =
  | 'tenant'      // <slug>.order.vhm.ng — a business's customer site
  | 'platform'    // admin.order.vhm.ng — super admin console
  | 'marketing'   // order.vhm.ng, www.order.vhm.ng — public landing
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

/**
 * Path segments that are reserved by the platform and can never be a tenant slug.
 *
 * This is the path-mode equivalent of `RESERVED_SLUGS`, and it is load-bearing: if
 * `/<segment>` is both a tenant site and a platform route, the route must win, or a
 * business called "admin" would capture the console. `lib/slug.ts` already
 * rejects these names at provisioning time; this list is the second lock, applied
 * at request time, so a row created before a route existed still cannot shadow it.
 */
export const RESERVED_PATHS: readonly string[] = [
  'api', 'admin', 'console', 'staff', 'manage', 'dashboard', 'account', 'login', 'logout',
  'register', 'signup', 'signin', 'invite', 'auth', 'callback', 'webhooks', 'cron',
  'health', 'status', 'assets', 'static', 'images', 'favicon.ico', 'robots.txt',
  'sitemap.xml', '_next', 't', 's', 'book', 'bookings', 'order', 'receipt',
  'help', 'support', 'docs', 'legal', 'privacy', 'terms', 'billing', 'payments',
  'forgot-password', 'reset-password',
];

const RESERVED_PATH_SET = new Set(RESERVED_PATHS);

/** Result of resolving a request path to a tenant. */
export interface ResolvedPath {
  readonly kind: 'tenant' | 'platform' | 'console' | 'marketing' | 'auth' | 'api' | 'unknown';
  /**
   * Present only when `kind === 'tenant'`.
   *
   * Absent for `api` deliberately: an API route is not scoped to a business by the
   * URL. Handlers that need a tenant read it from the session.
   */
  readonly slug?: string;
  /** The remainder of the path after the slug, always starting with `/`. */
  readonly rest: string;
}

/**
 * The business owner / manager console.
 *
 * Deliberately a **separate surface from `/admin`**. `/admin` is the *platform*
 * console for VHM staff, who are cross-tenant by design. Sharing one URL would put
 * cross-tenant power and single-tenant authority behind the same route, and the
 * natural next bug is a guard that permits the wrong one.
 *
 * The console is tenant-scoped: the business comes from the signed-in user's
 * membership, never from the URL.
 */
export const CONSOLE_PATHS: readonly string[] = ['console'];

/**
 * Legacy console paths that redirect into the console.
 *
 * `/dashboard` and `/manage` are what a user would reasonably try first. They are
 * reserved so no tenant can claim them, and the proxy redirects them to `/console`
 * rather than 404-ing. A redirect is friendlier than a dead end and costs nothing.
 */
export const CONSOLE_LEGACY_PATHS: readonly string[] = ['dashboard', 'manage'];

/**
 * Paths that belong to the authentication surface.
 *
 * These are reserved in `RESERVED_PATHS` so no tenant can claim them, and they are
 * singled out here so the proxy routes them rather than 404-ing. Without this list
 * `/login` would be indistinguishable from an unknown tenant slug.
 *
 * `signup` is here for the same reason: it is a public page (FR-005) that lives at
 * `/signup`, and it is reserved in `RESERVED_SLUGS` so no business can take the name.
 */
export const AUTH_PATHS: readonly string[] = [
  'login',
  'logout',
  'auth',
  'invite',
  'signup',
  'forgot-password',
  'reset-password',
  /*
   * The customer account surface (2026-12-24). Reserved so no tenant slug can claim
   * it, and listed here so the proxy passes `/account` through instead of treating it
   * as an unknown first segment. Separate from `/login` on purpose: one is the staff
   * door, this is the customer door.
   */
  'account',
];

/**
 * Resolve a URL path to a tenant.
 *
 * The first segment is the slug. Everything after it is handed back as `rest` so
 * the caller can route `/zema/t/<qrToken>` to the QR entry without re-parsing.
 *
 * Returns `marketing` for `/` and `platform` for `/admin`. An empty, reserved or
 * structurally invalid first segment returns `unknown` — never a default tenant.
 */
export function resolvePath(pathname: string | null | undefined): ResolvedPath {
  const raw = typeof pathname === 'string' ? pathname : '/';

  // Strip query and hash defensively: callers should pass a pathname, but a
  // missing split here would corrupt the slug.
  const withoutQuery = raw.split('?')[0]!.split('#')[0]!;

  // Collapse duplicate slashes and reject any traversal attempt outright.
  if (withoutQuery.includes('..') || withoutQuery.includes('\\')) {
    return { kind: 'unknown', rest: '/' };
  }

  const segments = withoutQuery.split('/').filter((s) => s.length > 0);

  if (segments.length === 0) {
    return { kind: 'marketing', rest: '/' };
  }

  const first = segments[0]!;
  const remainder = segments.slice(1);
  const rest = remainder.length > 0 ? `/${remainder.join('/')}` : '/';

  // Decode before validating, so `%61dmin` cannot slip past the reserved check.
  let decoded: string;
  try {
    decoded = decodeURIComponent(first).toLowerCase();
  } catch {
    return { kind: 'unknown', rest: '/' };
  }

  if (decoded === 'admin') {
    return { kind: 'platform', rest };
  }

  /*
   * API routes are a surface of their own.
   *
   * `api` is reserved so no tenant can claim it, which means path resolution would
   * otherwise return `unknown` and 404 every handler — including `/api/health` and,
   * later, the Paystack webhook. A webhook that 404s is a payment that never
   * confirms, so this must not be a security-only decision.
   */
  if (decoded === 'api') {
    return { kind: 'api', rest };
  }

  if (CONSOLE_PATHS.includes(decoded)) {
    return { kind: 'console', rest };
  }

  if (AUTH_PATHS.includes(decoded)) {
    return { kind: 'auth', rest };
  }

  if (RESERVED_PATH_SET.has(decoded) || isReservedSlug(decoded)) {
    return { kind: 'unknown', rest: '/' };
  }

  if (!validateSlug(decoded).valid) {
    return { kind: 'unknown', rest: '/' };
  }

  return { kind: 'tenant', slug: decoded, rest };
}

/** Build the canonical path-based public URL for a tenant slug. */
export function tenantPathUrl(slug: string, baseDomain: string, rest = '/'): string {
  const suffix = rest.startsWith('/') ? rest : `/${rest}`;
  return `https://${normaliseHost(baseDomain)}/${slug}${suffix === '/' ? '' : suffix}`;
}

/** Build the canonical host-based public URL for a tenant slug. */
export function tenantUrl(slug: string, baseDomain: string, path = '/'): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `https://${slug}.${normaliseHost(baseDomain)}${suffix}`;
}
