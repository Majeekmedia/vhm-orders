/**
 * Idle session sweep (FR-019).
 *
 * A cron-triggered route: Vercel Cron calls it daily (`0 3 * * *`). Each call closes
 * sessions idle beyond the configured period as `abandoned`, which frees the table for
 * the next guest.
 *
 * ## Why daily, and why that is still enough
 *
 * FR-019 originally ran every 15 minutes. Vercel's **Hobby** plan permits a cron only
 * once per day, and a 15-minute expression fails the deployment outright. The daily
 * cron is the backstop; `placeOrder` also sweeps the table it is about to use
 * (`shouldCloseSessionOnTouch`) so an abandoned table frees when the next guest scans —
 * not hours later. Same rule, two triggers: scheduled and on-demand.
 *
 * ## Why CRON_SECRET is the guard
 *
 * This endpoint has no user session — it is called by a scheduler, not a browser. The
 * shared secret in the `Authorization` header is what stops anyone else triggering a
 * sweep. It is compared in constant time so a timing oracle cannot recover it a byte at
 * a time, and the comparison runs even when the header is missing so the refusal time
 * does not depend on whether a secret was supplied.
 *
 * `CRON_SECRET` is unset in development, so the route refuses rather than running
 * unauthenticated. That is deliberate: a sweep is a write to real tables, and "it only
 * runs locally" is how a writable endpoint ends up in production.
 */

import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getServiceClient } from '@/lib/supabase';
import { runIdleSweep, type IdleCloseStore, type IdleSession } from '@/lib/idle-close';

export const dynamic = 'force-dynamic';

/** Constant-time comparison; lengths must match for timingSafeEqual. */
function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // Still do one comparison so the branch timing does not leak the length.
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

/*
 * Vercel Cron invokes this route with GET (and the Authorization header carries
 * CRON_SECRET). A POST-only handler returns 405 to every scheduled invocation, so
 * the sweep would silently never run in production. GET is exported for the cron;
 * POST stays for manual/test calls. Both use the same secret check.
 */
export async function GET(request: Request): Promise<NextResponse> {
  return handleSweep(request);
}

export async function POST(request: Request): Promise<NextResponse> {
  return handleSweep(request);
}

async function handleSweep(request: Request): Promise<NextResponse> {
  const expected = (process.env['CRON_SECRET'] ?? '').trim();
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : header;

  if (expected === '') {
    return NextResponse.json(
      { error: 'CRON_SECRET is not configured; the sweep is disabled.' },
      { status: 503 },
    );
  }
  if (!secretMatches(provided, expected)) {
    return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  }

  const supabase = getServiceClient();

  const store: IdleCloseStore = {
    async findOpenSessions(): Promise<readonly IdleSession[]> {
      const { data } = await supabase
        .from('order_sessions')
        .select('id, business_id, service_point_id, last_activity_at')
        .eq('status', 'open')
        .order('last_activity_at')
        .limit(500)
        .returns<
          {
            id: string;
            business_id: string;
            service_point_id: string;
            last_activity_at: string;
          }[]
        >();

      const sessions = data ?? [];
      if (sessions.length === 0) return [];

      /* Count orders still in progress per session, so a table with live work is not swept. */
      const { data: openOrders } = await supabase
        .from('orders')
        .select('order_session_id')
        .in(
          'order_session_id',
          sessions.map((row) => row.id),
        )
        .in('fulfilment_status', ['new', 'accepted', 'preparing', 'ready'])
        .returns<{ order_session_id: string | null }[]>();

      const countBySession = new Map<string, number>();
      for (const row of openOrders ?? []) {
        if (row.order_session_id === null) continue;
        countBySession.set(row.order_session_id, (countBySession.get(row.order_session_id) ?? 0) + 1);
      }

      return sessions.map((row) => ({
        id: row.id,
        businessId: row.business_id,
        servicePointId: row.service_point_id,
        lastActivityAt: row.last_activity_at,
        openOrderCount: countBySession.get(row.id) ?? 0,
      }));
    },

    async closeSession(session: IdleSession, nowIso: string): Promise<void> {
      /*
       * `closure_reason = 'abandoned'` is one of the four values the database comment
       * names, and the consistent-close check requires a reason on every closed session.
       * No `closed_by`: nobody did this — it was the sweep.
       */
      const { error } = await supabase
        .from('order_sessions')
        .update({
          status: 'closed',
          closed_at: nowIso,
          closure_reason: 'abandoned',
        })
        .eq('id', session.id)
        .eq('status', 'open');

      if (error) {
        console.error('[cron] idle close failed', { sessionId: session.id, code: error.code });
      }
    },
  };

  const result = await runIdleSweep(store);
  return NextResponse.json({ ok: true, ...result });
}
