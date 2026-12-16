/**
 * Tenant lookup for the customer site (FR-004, FR-003).
 *
 * The proxy tells us *which slug the visitor asked for*. It cannot tell us whether
 * that slug belongs to a real, active business — that requires the database, and
 * the proxy must never be trusted as the authority on tenancy.
 *
 * So every tenant page resolves the slug here before rendering anything. A slug
 * that does not exist, or whose business is suspended, is not renderable. This is
 * also why an unknown `/some-random-string` returns 404 rather than a placeholder.
 */

import { getServiceClient } from './supabase';

export type TenantLookup =
  | {
      readonly found: true;
      readonly id: string;
      readonly slug: string;
      readonly name: string;
      readonly status: 'active';
      /** Theme values the customer site is allowed to use. */
      readonly branding: Record<string, unknown>;
      readonly canonicalKind: 'path' | 'subdomain' | 'custom_domain';
      readonly canonicalHost: string | null;
    }
  | {
      readonly found: false;
      readonly reason: 'missing' | 'pending' | 'suspended' | 'error';
      /**
       * Present only for `pending` and `suspended`: the name a guest can be shown on the
       * "not taking orders" page (FR-003). A missing slug carries no name — there is
       * nothing to name, and reporting one would confirm which slugs exist.
       */
      readonly name?: string;
    };

interface BusinessRow {
  id: string;
  slug: string;
  name: string;
  status: 'pending' | 'active' | 'suspended';
  published_branding: Record<string, unknown> | null;
  branding: Record<string, unknown> | null;
  canonical_kind: 'path' | 'subdomain' | 'custom_domain';
  canonical_host: string | null;
}

/**
 * Resolve a slug to a renderable business.
 *
 * Uses the service client because a visitor is anonymous and RLS would otherwise
 * return nothing. That is safe here: the query is a single lookup by slug, returns
 * only public branding fields, and the result is treated as untrusted input by the
 * caller.
 */
export async function lookupTenant(slug: string): Promise<TenantLookup> {
  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from('businesses')
    .select('id, slug, name, status, branding, published_branding, canonical_kind, canonical_host')
    .eq('slug', slug)
    .maybeSingle<BusinessRow>();

  if (error) {
    // Log the code, never the whole row or the query.
    console.error('[tenant] lookup failed', { slug, code: error.code });
    return { found: false, reason: 'error' };
  }

  if (!data) return { found: false, reason: 'missing' };

  // A `pending` business has not been configured yet; a `suspended` one is blocked
  // deliberately. Neither may render a storefront, but both get a clear message
  // rather than a 404 — a guest who scanned a table sticker should not think the
  // sticker is broken (FR-003).
  if (data.status !== 'active') {
    return {
      found: false,
      reason: data.status === 'suspended' ? 'suspended' : 'pending',
      name: data.name,
    };
  }

  return {
    found: true,
    id: data.id,
    slug: data.slug,
    name: data.name,
    status: 'active',
    // Prefer the published theme so an unpublished preview never leaks (FR-007).
    branding: data.published_branding ?? data.branding ?? {},
    canonicalKind: data.canonical_kind,
    canonicalHost: data.canonical_host,
  };
}

/** The canonical URL for a business, per FR-002a. */
export function canonicalUrlFor(
  tenant: { slug: string; canonicalKind: string; canonicalHost: string | null },
  baseDomain = process.env.PLATFORM_BASE_DOMAIN ?? 'order.vhm.ng',
): string {
  if (tenant.canonicalKind === 'custom_domain' && tenant.canonicalHost) {
    return `https://${tenant.canonicalHost}/`;
  }
  if (tenant.canonicalKind === 'subdomain') {
    return `https://${tenant.slug}.${baseDomain}/`;
  }
  return `https://${baseDomain}/${tenant.slug}`;
}
