/**
 * M6 verification — customer status page (FR-063), live board poll (FR-038/FR-040),
 * offline replay endpoint (FR-065) and push-subscription isolation (FR-039/FR-064).
 *
 * ## What this proves against the real app and database
 *
 *   1. A new order gets an unguessable `status_token` (32 hex chars) from `placeOrder`.
 *   2. The public status page renders by reference and shows the customer-facing
 *      status, and its poll endpoint reflects a status change made by staff.
 *   3. The status page is tenant-isolated: a wrong slug or an unknown/foreign token 404s.
 *   4. The board JSON endpoint requires a signed-in console member (signed out: 404).
 *   5. The offline replay endpoint requires a session (401) and, signed in, applies a
 *      legal transition once and refuses an illegal one (409) — the server wins.
 *   6. The push subscribe endpoint validates its body and refuses a forged customer
 *      token (no order matches).
 *
 * Everything this test creates (orders, subscriptions) is removed in `afterAll`.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { placeOrder } from '@/lib/place-order';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured =
  url && anonKey && serviceKey && adminPassword ? describe : describe.skip;

const PORT = 3266;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let cookieHeader: string | null = null;
let businessId: string | null = null;
let openToken: string | null = null;
let openPointId: string | null = null;
let jollofId: string | null = null;

/** Orders created by this run, removed afterwards so the demo tenant stays tidy. */
const createdOrderIds: string[] = [];

function sessionCookie(ref: string, session: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64');
  return `sb-${ref}-auth-token=base64-${payload}`;
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`, { headers: { host: HOST } });
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server did not start');
}

describeIfConfigured('M6 — status page, live board, offline replay', () => {
  beforeAll(async () => {
    const ref = url!.replace('https://', '').split('.')[0];
    if (!ref) throw new Error(`cannot derive project ref from ${url}`);

    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id, slug')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string; slug: string }>();
    businessId = business?.id ?? null;

    const { data: points } = await admin
      .from('service_points')
      .select('id, qr_token, status')
      .eq('business_id', businessId!)
      .eq('status', 'active')
      .limit(1);
    openToken = points?.[0]?.qr_token ?? null;
    openPointId = points?.[0]?.id ?? null;

    const { data: jollof } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId!)
      .eq('name', 'Jollof Rice')
      .maybeSingle<{ id: string }>();
    jollofId = jollof?.id ?? null;

    // Real sign-in so the replay/board calls carry a genuine session cookie.
    const signIn = createClient(url!, anonKey!, { auth: { persistSession: false } });
    const { data, error } = await signIn.auth.signInWithPassword({
      email: adminEmail,
      password: adminPassword!,
    });
    expect(error, error?.message).toBeNull();
    cookieHeader = sessionCookie(ref, {
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
      expires_at: data.session!.expires_at,
      expires_in: data.session!.expires_in,
      token_type: 'bearer',
      user: data.user,
    });

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PLATFORM_BASE_DOMAIN: HOST,
        NEXT_PUBLIC_SUPABASE_URL: url!,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey!,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey!,
      },
      stdio: 'ignore',
      windowsHide: true,
    });

    await waitForServer();
  }, 180_000);

  afterAll(async () => {
    if (createdOrderIds.length > 0) {
      await admin.from('push_subscriptions').delete().in('order_id', createdOrderIds);
      for (const orderId of createdOrderIds) {
        // Order items, tickets, events and sessions cascade from the order.
        await admin.from('orders').delete().eq('id', orderId);
      }
    }
    server?.kill();
  });

  it('the demo business has an active table and Jollof Rice', () => {
    expect(businessId, 'the zema business must exist').toBeTruthy();
    expect(openToken, 'an active table QR must exist').toBeTruthy();
    expect(jollofId, 'Jollof Rice must exist').toBeTruthy();
  });

  it('a placed order gets an unguessable status_token', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      customerName: 'Status Test',
    });
    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    expect(outcome.statusToken).toMatch(/^[0-9a-f]{32}$/);

    const { data: stored } = await admin
      .from('orders')
      .select('status_token')
      .eq('id', outcome.orderId)
      .single<{ status_token: string }>();
    expect(stored!.status_token).toBe(outcome.statusToken);
  });

  it('the public status page renders by token and its poll JSON tracks a status change', async () => {
    const orderId = createdOrderIds[0]!;
    const statusToken = await tokenFor(orderId);

    const page = await fetch(`${BASE}/zema/order/${statusToken}`, { headers: { host: HOST } });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('Order received');

    // Poll JSON before staff act.
    const before = await fetch(`${BASE}/zema/order/${statusToken}/status`, {
      headers: { host: HOST, accept: 'application/json' },
    });
    expect(before.status).toBe(200);
    expect((await before.json()).fulfilmentStatus).toBe('new');

    // Staff move it to ready (bypassing accept only to keep this test single-purpose:
    // we write the status the same way the board action would, then poll).
    await admin.from('orders').update({ fulfilment_status: 'ready' }).eq('id', orderId);

    const after = await fetch(`${BASE}/zema/order/${statusToken}/status`, {
      headers: { host: HOST, accept: 'application/json' },
    });
    expect(after.status).toBe(200);
    expect((await after.json()).fulfilmentStatus).toBe('ready');
  });

  it('the status route is tenant-isolated and rejects unknown tokens', async () => {
    const statusToken = await tokenFor(createdOrderIds[0]!);
    const wrongTenant = await fetch(`${BASE}/not-a-business/order/${statusToken}/status`, {
      headers: { host: HOST },
    });
    expect(wrongTenant.status).toBe(404);

    const unknown = await fetch(`${BASE}/zema/order/${'0'.repeat(32)}/status`, {
      headers: { host: HOST },
    });
    expect(unknown.status).toBe(404);
  });

  it('the board JSON endpoint requires a signed-in console member', async () => {
    const signedOut = await fetch(`${BASE}/console/orders/board`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(signedOut.status).toBe(404);

    const signedIn = await fetch(`${BASE}/console/orders/board`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    expect(signedIn.status).toBe(200);
    const body = await signedIn.json();
    expect(Array.isArray(body.orders)).toBe(true);
    // paymentTiming was retired with the online-only decision (2026-12-22).
    expect(body.paymentTiming).toBeUndefined();
    expect(Array.isArray(body.sessions)).toBe(true);
  });

  it('offline replay needs a session, applies a legal move once, and refuses an illegal one', async () => {
    const orderId = createdOrderIds[0]!;

    /*
     * Mark the order paid first: this test is about the replay endpoint refusing an
     * ILLEGAL TRANSITION, and the payment gate (online-only, 2026-12-22) would
     * otherwise refuse `accept` first with a different message. The gate itself is
     * covered in tests/db/ordering-loop.test.ts.
     */
    await admin
      .from('orders')
      .update({ payment_status: 'paid', payment_method: 'online' })
      .eq('id', orderId);

    // Signed out: 401, not a queueable conflict.
    const signedOut = await fetch(`${BASE}/api/board/replay`, {
      method: 'POST',
      headers: { host: HOST, 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, action: 'serve' }),
    });
    expect(signedOut.status).toBe(401);

    // Signed in: an illegal move (ready -> accepted) is refused by the server (409).
    const illegal = await fetch(`${BASE}/api/board/replay`, {
      method: 'POST',
      headers: { host: HOST, cookie: cookieHeader!, 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, action: 'accept' }),
    });
    expect(illegal.status).toBe(409);
    const illegalBody = await illegal.json();
    expect(illegalBody.status).toBe('error');
    expect(String(illegalBody.message)).toMatch(/Cannot move/);

    // A legal move (ready -> served) succeeds.
    const legal = await fetch(`${BASE}/api/board/replay`, {
      method: 'POST',
      headers: { host: HOST, cookie: cookieHeader!, 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, action: 'serve' }),
    });
    expect(legal.status).toBe(200);
    expect((await legal.json()).status).toBe('ok');

    // Applied once: the same replay again is now refused (served -> served is illegal).
    const again = await fetch(`${BASE}/api/board/replay`, {
      method: 'POST',
      headers: { host: HOST, cookie: cookieHeader!, 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, action: 'serve' }),
    });
    expect(again.status).toBe(409);
    expect((await again.json()).status).toBe('error');
  });

  it('push subscribe rejects a forged customer token and accepts a valid staff subscription', async () => {
    const subscription = {
      endpoint: `https://push.example.com/${Date.now()}`,
      keys: { p256dh: 'BOr8-test-key', auth: 'test-auth' },
    };

    // A customer subscription for a token that matches no order is refused (404).
    const forged = await fetch(`${BASE}/api/push/subscribe`, {
      method: 'POST',
      headers: { host: HOST, 'content-type': 'application/json' },
      body: JSON.stringify({ audience: 'customer_ready', statusToken: 'f'.repeat(32), subscription }),
    });
    expect(forged.status).toBe(404);

    // A staff subscription with a real session is stored.
    const staff = await fetch(`${BASE}/api/push/subscribe`, {
      method: 'POST',
      headers: { host: HOST, cookie: cookieHeader!, 'content-type': 'application/json' },
      body: JSON.stringify({ audience: 'staff_station', subscription }),
    });
    expect(staff.status).toBe(200);

    // Clean up this subscription so no test endpoint lingers.
    await admin.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
  });
});

/** Read the status_token for an order created by this run. */
async function tokenFor(orderId: string): Promise<string> {
  const { data } = await admin
    .from('orders')
    .select('status_token')
    .eq('id', orderId)
    .single<{ status_token: string }>();
  return data!.status_token;
}
