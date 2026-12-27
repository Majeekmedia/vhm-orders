/**
 * Board JSON for live polling (FR-038, FR-040).
 *
 * The board polls this when realtime is unavailable or as a safety net. It re-runs the
 * same `loadBoard` the page uses, so the payload matches the initial render exactly.
 * Authorised by the same console context + permission; a signed-out caller is a 404.
 */

import { NextResponse } from 'next/server';
import { getConsoleContext } from '@/lib/console-context';
import { loadBoard } from '@/lib/board-loader';
import { allows } from '@/lib/policy';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const context = await getConsoleContext();
  if (!context) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const canRead =
    allows(context.actor, 'order.read.all') ||
    allows(context.actor, 'order.read.venue') ||
    allows(context.actor, 'order.read.station');
  if (!canRead) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const data = await loadBoard(context);
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
}
