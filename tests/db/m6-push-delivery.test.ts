/**
 * M6 push delivery (FR-039 staff station alerts, FR-064 customer "order ready").
 *
 * ## What this proves against the real database
 *
 * The pure helpers in `lib/push.test.ts` prove the matching/payload logic; this test
 * proves the **sender queries the real tables correctly**:
 *
 *   1. A staff subscription broad to the business is notified for an accepted order.
 *   2. A staff subscription pinned to a station is notified only when the order has a
 *      ticket for that station — a pinned device is NOT woken for another station.
 *   3. A customer subscription on the order is notified with the canonical status URL.
 *   4. Delivery is recorded: success stamps `last_success_at`, a 410 removes the dead
 *      subscription, a 500 keeps it with a short `last_error` code.
 *
 * A fake transport is injected so no real push service is contacted. The sender's DB
 * reads and writes are the real thing, which is where a wrong column name or a missing
 * `business_id` filter would show up.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { placeOrder } from '@/lib/place-order';
import { notifyCustomerOrderReady, notifyStaffOfAcceptedOrder } from '@/lib/push-sender';
import type { PushConfig, PushNotificationPayload, PushTarget } from '@/lib/push';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

/** A syntactically valid VAPID config so the sender does not short-circuit. */
const TEST_CONFIG: PushConfig = {
  subject: 'https://order.vhm.ng',
  publicKey: 'test-public-key',
  privateKey: 'test-private-key',
};

interface Call {
  readonly target: PushTarget;
  readonly payload: PushNotificationPayload;
}

function recordingTransport(calls: Call[], failWith?: { statusCode?: number }) {
  return async (target: PushTarget, payload: PushNotificationPayload) => {
    calls.push({ target, payload });
    if (failWith) throw failWith;
  };
}

let admin: SupabaseClient;
let businessId: string | null = null;
let businessSlug = 'zema';
let openToken: string | null = null;
let openPointId: string | null = null;
let menuItemId: string | null = null;
let userId: string | null = null;

/** Every subscription endpoint created by this run, removed afterwards. */
const createdEndpoints: string[] = [];
/** Orders created by this run, removed afterwards. */
const createdOrderIds: string[] = [];
/** Stations created for the "another station" case. */
const createdStationIds: string[] = [];

/** A unique push endpoint per subscription, so tests never collide. */
function endpointFor(label: string): string {
  const endpoint = `https://push.example.com/${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  createdEndpoints.push(endpoint);
  return endpoint;
}

async function addStaffSubscription(endpoint: string, stationId: string | null): Promise<void> {
  const { error } = await admin.from('push_subscriptions').insert({
    user_id: userId!,
    order_id: null,
    business_id: businessId!,
    station_id: stationId,
    endpoint,
    p256dh: 'test-p256dh',
    auth: 'test-auth',
    audience: 'staff_station',
  });
  expect(error, error?.message).toBeNull();
}

describeIfConfigured('M6 push delivery — station targeting and the customer ready push', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id, slug')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string; slug: string }>();
    businessId = business?.id ?? null;
    businessSlug = business?.slug ?? 'zema';

    const { data: points } = await admin
      .from('service_points')
      .select('id, qr_token')
      .eq('business_id', businessId!)
      .eq('status', 'active')
      .limit(1);
    openToken = points?.[0]?.qr_token ?? null;
    openPointId = points?.[0]?.id ?? null;

    // Pick a menu item that routes to a station (Suya Skewers -> Kitchen) and is not
    // stock-tracked, so the order is accepted and the station filter has a real id to
    // match against. Station routing is the point of the FR-039 test below.
    const { data: item } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId!)
      .not('station_id', 'is', null)
      .eq('is_stock_tracked', false)
      .eq('status', 'active')
      .limit(1);
    menuItemId = item?.[0]?.id ?? null;

    // A real staff user id for the push_subscriptions owner check.
    const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
    userId = users?.users?.[0]?.id ?? null;
  });

  afterAll(async () => {
    for (const endpoint of createdEndpoints) {
      await admin.from('push_subscriptions').delete().eq('endpoint', endpoint);
    }
    for (const orderId of createdOrderIds) {
      await admin.from('push_subscriptions').delete().eq('order_id', orderId);
      await admin.from('orders').delete().eq('id', orderId);
    }
    for (const stationId of createdStationIds) {
      await admin.from('stations').delete().eq('id', stationId);
    }
  });

  it('the demo business has an active table, an item and a user', () => {
    expect(businessId).toBeTruthy();
    expect(openToken).toBeTruthy();
    expect(menuItemId).toBeTruthy();
    expect(userId).toBeTruthy();
  });

  it('notifies a broad staff subscription, a matching pinned one, and not a mismatched one', async () => {
    const outcome = await placeOrder({
      businessSlug,
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: menuItemId!, quantity: 1 }],
      customerName: 'Push Test',
    });
    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    const { data: tickets } = await admin
      .from('order_tickets')
      .select('station_id, station_name')
      .eq('order_id', outcome.orderId);
    const ticketStations = (tickets ?? [])
      .map((ticket) => ticket.station_id as string | null)
      .filter((id): id is string => typeof id === 'string' && id !== '');
    expect(ticketStations.length, 'the order must have at least one routed station').toBeGreaterThan(0);

    // A station the order does NOT route to. Create a fresh one so the test is not
    // dependent on which stations the seeded item happens to use.
    const suffix = Math.random().toString(36).slice(2, 8);
    const { data: otherStation } = await admin
      .from('stations')
      .insert({
        business_id: businessId!,
        name: `Test Station ${suffix}`,
        slug: `test-station-${suffix}`,
        is_active: true,
      })
      .select('id')
      .single<{ id: string }>();
    expect(otherStation?.id).toBeTruthy();
    createdStationIds.push(otherStation!.id);

    const broadEndpoint = endpointFor('broad');
    const pinnedEndpoint = endpointFor('pinned');
    const otherEndpoint = endpointFor('other');
    await addStaffSubscription(broadEndpoint, null);
    await addStaffSubscription(pinnedEndpoint, ticketStations[0]!);
    await addStaffSubscription(otherEndpoint, otherStation!.id);

    const calls: Call[] = [];
    await notifyStaffOfAcceptedOrder(outcome.orderId, businessId!, {
      config: TEST_CONFIG,
      transport: recordingTransport(calls),
    });

    const endpoints = calls.map((call) => call.target.endpoint);
    expect(endpoints).toContain(broadEndpoint);
    expect(endpoints).toContain(pinnedEndpoint);
    expect(endpoints).not.toContain(otherEndpoint);

    // The payload directs staff to the board and names the order.
    const broadCall = calls.find((call) => call.target.endpoint === broadEndpoint);
    expect(broadCall?.payload.title).toContain(outcome.reference);
    expect(broadCall?.payload.url).toContain('/console/orders');

    // Delivery success is recorded on the row.
    const { data: broadRow } = await admin
      .from('push_subscriptions')
      .select('last_success_at, last_error')
      .eq('endpoint', broadEndpoint)
      .single<{ last_success_at: string | null; last_error: string | null }>();
    expect(broadRow?.last_success_at).toBeTruthy();
    expect(broadRow?.last_error).toBeNull();
  });

  it('notifies the customer subscription with the canonical status URL', async () => {
    const outcome = await placeOrder({
      businessSlug,
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: menuItemId!, quantity: 1 }],
      customerName: 'Push Customer',
    });
    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    const endpoint = endpointFor('customer');
    const { error } = await admin.from('push_subscriptions').insert({
      user_id: null,
      order_id: outcome.orderId,
      business_id: businessId!,
      endpoint,
      p256dh: 'test-p256dh',
      auth: 'test-auth',
      audience: 'customer_ready',
    });
    expect(error, error?.message).toBeNull();

    const calls: Call[] = [];
    const count = await notifyCustomerOrderReady(outcome.orderId, businessId!, {
      config: TEST_CONFIG,
      transport: recordingTransport(calls),
    });

    expect(count).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.payload.title).toBe('Your order is ready');
    expect(calls[0]!.payload.url).toContain(`/${businessSlug}/order/${outcome.statusToken}`);
  });

  it('a 410 removes the subscription; a 500 keeps it and records a short error code', async () => {
    const outcome = await placeOrder({
      businessSlug,
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: menuItemId!, quantity: 1 }],
      customerName: 'Push Gone',
    });
    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    const goneEndpoint = endpointFor('gone');
    const flakyEndpoint = endpointFor('flaky');
    await addStaffSubscription(goneEndpoint, null);
    await addStaffSubscription(flakyEndpoint, null);

    const calls: Call[] = [];
    await notifyStaffOfAcceptedOrder(outcome.orderId, businessId!, {
      config: TEST_CONFIG,
      transport: async (target, payload) => {
        calls.push({ target, payload });
        if (target.endpoint === goneEndpoint) throw { statusCode: 410 };
        throw { statusCode: 500 };
      },
    });

    const { data: goneRow } = await admin
      .from('push_subscriptions')
      .select('id')
      .eq('endpoint', goneEndpoint)
      .maybeSingle<{ id: string }>();
    expect(goneRow, 'a 410 subscription should be deleted').toBeNull();

    const { data: flakyRow } = await admin
      .from('push_subscriptions')
      .select('last_error')
      .eq('endpoint', flakyEndpoint)
      .single<{ last_error: string | null }>();
    expect(flakyRow?.last_error).toBe('http_500');
  });
});
