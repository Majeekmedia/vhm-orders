/**
 * Short link redirect (FR-006a).
 *
 * `GET /s/<key>` → 301 to the business's canonical URL.
 *
 * Deliberately NOT at `/<key>`: a short link at the root would collide with tenant
 * slugs, and a business called "zema" and a short key "zema" cannot both own
 * `/zema`. The `/s/` prefix keeps the two namespaces apart by construction rather
 * than by a reserved-word list that has to be remembered.
 *
 * This route is also why a QR code must never encode a short link: this is one
 * extra network hop plus a database lookup between a guest scanning a sticker and
 * seeing a menu.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { getServiceClient } from '@/lib/supabase';
import { RESERVED_PATHS } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/** Never cache a redirect: an alias can be disabled at any moment. */
const NO_STORE = { 'cache-control': 'no-store, max-age=0' } as const;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
): Promise<NextResponse> {
  const { key: rawKey } = await params;
  const key = (rawKey ?? '').trim().toLowerCase();

  // Defence in depth: the proxy should never route a reserved word here, but a
  // direct hit on this handler must not be able to resolve one either.
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key) || RESERVED_PATHS.includes(key)) {
    return new NextResponse('Not found', { status: 404, headers: NO_STORE });
  }

  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from('short_links')
    .select('id, target_url, is_active')
    .eq('key', key)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    // Never leak the database error to a visitor.
    console.error('[short-link] lookup failed', { key, code: error.code });
    return new NextResponse('Not found', { status: 404, headers: NO_STORE });
  }

  if (!data) {
    return new NextResponse('Not found', { status: 404, headers: NO_STORE });
  }

  // Count the hit without blocking the redirect.
  //
  // Uses a database function for an atomic increment. A read-then-write from here
  // would lose concurrent hits, and Supabase's client cannot express `x = x + 1`.
  // Any failure is swallowed: the visitor's link working matters more than our
  // analytics.
  void supabase
    .rpc('increment_short_link_hit', { link_id: data.id })
    .then(() => undefined, () => undefined);

  // 301, not 302: a short link is a permanent alias for the canonical URL.
  return NextResponse.redirect(data.target_url, { status: 301, headers: NO_STORE });
}
