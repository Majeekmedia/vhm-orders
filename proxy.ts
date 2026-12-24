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
import { createServerClient } from '@supabase/ssr';
import { applyTenantHeaders } from '@/lib/tenant-headers';
import { CONSOLE_LEGACY_PATHS, resolveHost, resolvePath } from '@/lib/tenant';

const BASE_DOMAIN = process.env.PLATFORM_BASE_DOMAIN ?? 'order.vhm.ng';

function notFound(): NextResponse {
  // 404 with no detail. Not a redirect to a default site, and not an error that
  // reveals which slugs or hosts exist.
  return new NextResponse('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' },
  });
}

/**
 * Refresh the Supabase session and carry any rotated cookies onto the response.
 *
 * This must happen in the proxy because a Server Component cannot write cookies.
 * If a refresh rotates the token and the new cookie is not returned, the user is
 * silently signed out at the next request — the classic "logged out after 5 minutes"
 * bug that is very hard to trace back to this missing step.
 *
 * Failure is not fatal: an unauthenticated visitor simply proceeds without a
 * session, and page-level auth decides what they may see.
 */
async function refreshSession(request: NextRequest, response: NextResponse): Promise<NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Without configuration there is nothing to refresh; do not break the request.
  if (!url || !anonKey) return response;

  try {
    const supabase = createServerClient(url, anonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    });

    await supabase.auth.getUser();
  } catch (error) {
    // Never fail the request because a refresh failed. Log a code, not the token.
    console.error('[proxy] session refresh failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    });
  }

  return response;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const response = await resolveAndRoute(request);

  // Every routed response passes through the session refresh, including 404s and
  // rewrites. Skipping it on any branch would silently break session rotation for
  // whatever fell down that branch.
  return refreshSession(request, response);
}

/**
 * Resolve the surface and build the response.
 *
 * Split from `proxy()` so the refresh step cannot be forgotten on a new branch.
 */
async function resolveAndRoute(request: NextRequest): Promise<NextResponse> {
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
  const pathname = request.nextUrl.pathname;

  /*
   * Legacy console paths, handled before path resolution.
   *
   * `/dashboard` and `/manage` are reserved, so `resolvePath` would return
   * `unknown` and 404 them. They are what a user would reasonably try first, so
   * they redirect instead of dead-ending. Handled here because routing already
   * lives in the proxy, and a second routing mechanism is a second place to get it
   * wrong.
   */
  const firstSegment = pathname.split('/').filter((part) => part.length > 0)[0] ?? '';
  if (CONSOLE_LEGACY_PATHS.includes(firstSegment)) {
    return NextResponse.redirect(new URL('/console', request.url), 308);
  }

  const byPath = resolvePath(pathname);

  if (byPath.kind === 'unknown') {
    return notFound();
  }

  if (byPath.kind === 'tenant' && byPath.slug !== undefined) {
    /*
     * REWRITE, not `next()`. With path-based routing the public URL contains the slug
     * (`/zema`), but no route exists for it - the pages live under `/t/`. Passing the
     * request through unchanged makes Next look for a `/zema` route and return its own
     * 404. Rewriting maps the public path onto a real route while the address bar keeps
     * showing `/zema`, which is what makes the path canonical.
     *
     * The BARE path goes to the landing page (FR-009a), not to `/`. `/` used to render a
     * milestone placeholder; a guest arriving from Instagram now needs the shop window,
     * and the landing page is what offers the table picker that leads on to ordering.
     *
     * A remainder is preserved, so `/zema/t/<token>` still becomes `/t/<token>` - the QR
     * path is unchanged and goes straight to that table's menu.
     */
    /*
     * Route the remainder:
     *   /              -> /t/landing            the business shop window (FR-009a)
     *   /v/<slug>      -> /t/venue/<slug>       one venue's own page (FR-009a)
     *   /order/<token> -> /t/order/<token>      customer order status (FR-063)
     *   /t/<token>     -> unchanged             the QR entry
     *
     * The /v/ prefix is why a venue page can never collide with the QR route: a venue
     * slug lives under /v/, a QR token lives under /t/. The /order/ prefix likewise
     * separates the status page from the QR path so each has one clear meaning.
     */
    const venueMatch = /^\/v\/([^/]+)\/?$/.exec(byPath.rest);
    const orderMatch = /^\/order\/([^/]+)(\/status)?\/?$/.exec(byPath.rest);
    const target =
      byPath.rest === '/'
        ? '/t/landing'
        : venueMatch !== null
          ? `/t/venue/${venueMatch[1]!}`
          : orderMatch !== null
            ? `/t/order/${orderMatch[1]!}${orderMatch[2] ?? ''}`
            : byPath.rest;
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

  /*
   * API routes pass through unchanged.
   *
   * No tenant is resolved from the path: an API handler that needs a business reads
   * it from the session, because a caller could otherwise choose their own tenant by
   * choosing a URL.
   */
  if (byPath.kind === 'api') {
    return NextResponse.next({
      request: { headers: applyTenantHeaders(request.headers, { surface: 'api' }) },
    });
  }

  if (byPath.kind === 'console') {
    return NextResponse.next({
      request: { headers: applyTenantHeaders(request.headers, { surface: 'console' }) },
    });
  }

  if (byPath.kind === 'auth') {
    return NextResponse.next({
      request: { headers: applyTenantHeaders(request.headers, { surface: 'auth' }) },
    });
  }

  return NextResponse.next({
    request: { headers: applyTenantHeaders(request.headers, { surface: 'marketing' }) },
  });
}

/**
 * Run on everything except static assets, so an image request never pays the cost
 * of tenant resolution and a missing asset still returns its own 404.
 *
 * `/brand/` and the PWA files are excluded for the same reason: without the exclusion
 * the proxy treats `brand` (or `manifest.webmanifest`, `icon-192.png`) as a tenant slug
 * and 404s it - the app is then not installable as a PWA.
 */
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|sw.js|brand/|manifest\\.webmanifest|icon-\\d+\\.png).*)',
  ],
};
