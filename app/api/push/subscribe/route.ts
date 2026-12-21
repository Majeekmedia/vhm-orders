/**
 * Push subscription registration (FR-039 staff, FR-064 customer).
 *
 * One endpoint for both audiences:
 *   - `staff_station`  — the signed-in staff member's browser, for their board.
 *   - `customer_ready` — a customer's browser on the status page, authorised by the
 *                        order's status token (no account needed).
 *
 * The endpoint is an upsert on the browser's push endpoint (unique), so re-subscribing
 * updates rather than duplicating. Nothing here *sends*; delivery is best-effort and is
 * skipped entirely when VAPID keys are not configured (FR-064).
 */

import { NextResponse } from 'next/server';
import { getServiceClient } from '@/lib/supabase';
import { getConsoleContext } from '@/lib/console-context';
import { readPushSubscription, isPushAudience } from '@/lib/push';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  }

  const obj = (body ?? {}) as Record<string, unknown>;
  const audience = typeof obj['audience'] === 'string' ? obj['audience'] : '';
  if (!isPushAudience(audience)) {
    return NextResponse.json({ error: 'Invalid audience' }, { status: 400 });
  }

  const sub = readPushSubscription(obj['subscription']);
  if (!sub) return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 });

  const supabase = getServiceClient();

  if (audience === 'staff_station') {
    // The console context is the tenant scope: the business is never taken from the body.
    const context = await getConsoleContext();
    if (!context) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    /*
     * FR-039: a staff member may pin their device to one station, or leave it unset to
     * receive every station in the business. A station id from the body is validated
     * against THIS business so a crafted id cannot subscribe a device to another tenant's
     * station (or to a random uuid).
     */
    const rawStation = typeof obj['stationId'] === 'string' ? obj['stationId'].trim() : '';
    let stationId: string | null = null;
    if (rawStation !== '') {
      if (!UUID.test(rawStation)) {
        return NextResponse.json({ error: 'Invalid station' }, { status: 400 });
      }
      const { data: station } = await supabase
        .from('stations')
        .select('id')
        .eq('id', rawStation)
        .eq('business_id', context.business.id)
        .maybeSingle<{ id: string }>();
      if (!station) return NextResponse.json({ error: 'Invalid station' }, { status: 400 });
      stationId = station.id;
    }

    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: context.actor.userId,
        order_id: null,
        business_id: context.business.id,
        station_id: stationId,
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        audience,
      },
      { onConflict: 'endpoint' },
    );
    if (error) {
      console.error('[push] staff subscribe failed', { code: error.code });
      return NextResponse.json({ error: 'Could not save subscription' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, stationId });
  }

  // customer_ready: authorised by the order's status token.
  const statusToken = typeof obj['statusToken'] === 'string' ? obj['statusToken'] : '';
  if (!/^[0-9a-f]{32}$/.test(statusToken)) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 400 });
  }
  const { data: order } = await supabase
    .from('orders')
    .select('id, business_id')
    .eq('status_token', statusToken)
    .maybeSingle<{ id: string; business_id: string }>();
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: null,
      order_id: order.id,
      business_id: order.business_id,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      audience,
    },
    { onConflict: 'endpoint' },
  );
  if (error) {
    console.error('[push] customer subscribe failed', { code: error.code });
    return NextResponse.json({ error: 'Could not save subscription' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
