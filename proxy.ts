/**
 * Tenant proxy.
 *
 * In Next.js 16 the `middleware` file convention was renamed to `proxy`
 * (https://nextjs.org/docs/messages/middleware-to-proxy). It sits at the network
 * boundary in front of the app and runs on the Node.js runtime.
 *
 * It resolves the tenant from **two** sources, in priority order:
 *
 * 1. **Host** — `<slug>.order.vhm.ng` or a custom domain. Only reachable once a
 *    hostname is attached to the Vercel project, so it is inert at launch.
 * 2. **Path** — `order.vhm.ng/<slug>`. The canonical form today, because it needs
 *    no DNS work per tenant and has no practical tenant ceiling.
 *
 * Whichever source matches, the slug travels to the page in a request header that
 * **this file sets**, after stripping any inbound value. The page then confirms the
 * slug against the database; the proxy never authorises, because authorising here
 * would mean authorising against unverified data.
 *
 * An unknown first path segment on our own domain is a genuine 404 — never a
 * fallback to a default tenant and never a marketing page.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { applyTenantHeaders } from '@/lib/tenant-headers';
import { resolveHost, resolvePath } from '@/lib/tenant';

const BASE_DOMAIN = process.env.PLATFORM_BASE_DOMAIN ?? 'order.vhm.ng';

function notFound(): NextResponse {
  // 404 with no detail. Not a redirect to a default site, and not an error that
  // reveals which slugs or hosts exist.
  return new NextResponse('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' },
  });
}

export function proxy(request: NextRequest): NextResponse {
  const host = request.headers.get('host');

  // 1. Host takes priority: a hostname attached to this project is an explicit
  //    claim by the platform, so it outranks whatever the path says.
  const byHost = resolveHost(host, { baseDomain: BASE_DOMAIN });

  if (byHost.kind === 'unknown') {
    return notFound();
  }

  if (byHost.kind === 'platform') {
    return NextResponse.next({
      request: { headers: applyTenantHeaders(request.headers, { surface: 'platform' }) },
    });
  }

  if (byHost.kind === 'tenant' && byHost.slug !== undefined) {
    return NextResponse.next({
      request: {
        headers: applyTenantHeaders(request.headers, {
          surface: 'tenant',
          slug: byHost.slug,
        }),
      },
    });
  }

  // 2. Marketing host: the tenant may still come from the path.
  const byPath = resolvePath(request.nextUrl.pathname);

  if (byPath.kind === 'unknown') {
    return notFound();
  }

  if (byPath.kind === 'tenant' && byPath.slug !== undefined) {
    // REWRITE, not `next()`. With path-based routing the public URL contains the
    // slug (`/zema`), but no route exists for it — the storefront lives at `/`.
    // Passing the request through unchanged makes Next look for a `/zema` route
    // and return its own 404. Rewriting maps `/zema` to `/` while the address bar
    // keeps showing `/zema`, which is what makes the path canonical.
    //
    // The remainder is preserved, so `/zema/t/<token>` becomes `/t/<token>`.
    const target = byPath.rest === '/' ? '/' : byPath.rest;
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = target;

    return NextResponse.rewrite(rewriteUrl, {
      request: {
        headers: applyTenantHeaders(request.headers, {
          surface: 'tenant',
          slug: byPath.slug,
        }),
      },
    });
  }

  if (byPath.kind === 'platform') {
    return NextResponse.next({
      request: { headers: applyTenantHeaders(request.headers, { surface: 'platform' }) },
    });
  }

  return NextResponse.next({
    request: { headers: applyTenantHeaders(request.headers, { surface: 'marketing' }) },
  });
}

/**
 * Run on everything except static assets, so an image request never pays the cost
 * of tenant resolution and a missing asset still returns its own 404.
 */
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)'],
};
