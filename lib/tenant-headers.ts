/**
 * Tenant header plumbing.
 *
 * Kept separate from `middleware.ts` so it is pure (no `next/server` import) and
 * therefore unit-testable in a plain node environment.
 *
 * Security note: the slug travels to pages as a request header that this
 * middleware sets. A client can send that header itself, so every downstream
 * consumer must read the value **after** `applyTenantHeaders()` has stripped the
 * inbound one. Never read the header from the raw inbound request.
 */

/** Header carrying the resolved tenant slug. Stripped from all inbound requests. */
export const TENANT_HEADER = 'x-vhm-tenant';

/** Header carrying the resolved surface kind. */
export const SURFACE_HEADER = 'x-vhm-surface';

export type Surface = 'tenant' | 'platform' | 'console' | 'marketing' | 'auth' | 'api' | 'unknown';

/**
 * Build forwarded request headers, dropping any client-supplied tenant headers
 * first.
 *
 * Without the delete, a request carrying `x-vhm-tenant: some-other-business`
 * would reach the page with an attacker-chosen tenant. Deleting before setting is
 * the entire reason this function exists.
 *
 * Returns a new `Headers` and never mutates the caller's object.
 */
export function applyTenantHeaders(
  inbound: Headers,
  values: { slug?: string; surface: Surface },
): Headers {
  const headers = new Headers(inbound);
  headers.delete(TENANT_HEADER);
  headers.delete(SURFACE_HEADER);

  headers.set(SURFACE_HEADER, values.surface);
  if (values.slug !== undefined && values.slug !== '') {
    headers.set(TENANT_HEADER, values.slug);
  }
  return headers;
}

/**
 * Read the tenant slug a trusted middleware set.
 *
 * Returns `null` when absent. Callers must treat `null` as "no tenant" and
 * 404 — never as "use the default tenant".
 */
export function readTenantSlug(headers: Headers): string | null {
  const slug = headers.get(TENANT_HEADER);
  return slug !== null && slug !== '' ? slug : null;
}
