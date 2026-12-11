/**
 * Tenant proxy.
 *
 * In Next.js 16 the `middleware` file convention was renamed to `proxy`
 * (https://nextjs.org/docs/messages/middleware-to-proxy). The purpose is the same:
 * it sits at the network boundary in front of the app, and runs on the Node.js
 * runtime.
 *
 * Its only jobs are:
 *
 * 1. Resolve the request host to a surface (tenant / platform / marketing).
 * 2. Reject hosts that match nothing — **fail closed**, never a default tenant.
 * 3. Pass the resolved slug downstream as a request header the server set.
 *
 * It deliberately does NOT check permissions or load business data. Authorising
 * here would mean authorising against unverified data; the page verifies against
 * the database instead.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { applyTenantHeaders } from '@/lib/tenant-headers';
import { resolveHost } from '@/lib/tenant';

const BASE_DOMAIN = process.env.PLATFORM_BASE_DOMAIN ?? 'order.vhm.ng';

export function proxy(request: NextRequest): NextResponse {
  const host = request.headers.get('host');
  const resolved = resolveHost(host, { baseDomain: BASE_DOMAIN });

  if (resolved.kind === 'unknown') {
    // 404 with no detail. Not a redirect to a default site, and not an error that
    // reveals which hosts exist.
    return new NextResponse('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' },
    });
  }

  const headers = applyTenantHeaders(request.headers, {
    surface: resolved.kind,
    ...(resolved.slug !== undefined ? { slug: resolved.slug } : {}),
  });

  return NextResponse.next({ request: { headers } });
}

/**
 * Run on everything except static assets, so an image request never pays the cost
 * of tenant resolution and a missing asset still returns its own 404.
 */
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)'],
};
