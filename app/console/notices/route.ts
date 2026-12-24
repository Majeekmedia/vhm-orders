/**
 * Notice count for the header bell (polling).
 *
 * Mirrors `/console/orders/board`: re-runs the same loader the server render used, so
 * the JSON matches. A signed-out caller gets 404, not an empty list, so a stale cookie
 * cannot make a signed-out browser believe it has no notices.
 */

import { NextResponse } from 'next/server';
import { getConsoleContext } from '@/lib/console-context';
import { loadNotices } from '@/lib/notices-loader';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const context = await getConsoleContext();
  if (!context) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const payload = await loadNotices(context);
  return NextResponse.json(payload, { headers: { 'cache-control': 'no-store' } });
}
