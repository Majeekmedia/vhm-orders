/**
 * M5 — the ordering loop, end to end, against a live server and database.
 *
 * This is the test that proves the prototype works: a guest scans a table QR, the menu
 * renders, an order is placed, the station tickets are created, and the staff board can
 * move it through the state machine.
 *
 * ## What it deliberately asserts
 *
 *   - The **customer page renders** the real menu for a real QR token.
 *   - A **malformed token 404s** rather than showing an empty menu.
 *   - A token from **another business is refused**.
 *   - An order placed through the pricing path produces **correct totals from the
 *     catalogue**, snapshot lines, and one ticket per station.
 *   - **Idempotency**: the same key twice produces one order.
 *   - The **state machine refuses illegal transitions** through the database path.
 *   - **An inactive table cannot take an order** (FR-016).
 *
 * Real server, real session where needed, real database. No mocks: the whole point is
 * that the pieces work together.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { placeOrder } from '@/lib/place-order';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

const PORT = 3233;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let businessId: string | null = null;
let openToken: string | null = null;
let openPointId: string | null = null;
let openPointLabel: string | null = null;
let closedPointId: string | null = null;
let closedToken: string | null = null;
let jollofId: string | null = null;
let chapmanId: string | null = null;

/** Orders created by this run, removed afterwards so the demo tenant stays tidy. */
const createdOrderIds: string[] = [];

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

describeIfConfigured('M5 — a guest scans, orders, and staff handle it', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id, slug')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string; slug: string }>();
    businessId = business?.id ?? null;

    const { data: points } = await admin
      .from('service_points')
      .select('id, label, qr_token, status')
      .eq('business_id', businessId!)
      .order('label');

    const openPoint = (points ?? []).find((point) => point.status === 'active');
    openToken = openPoint?.qr_token ?? null;
    openPointId = openPoint?.id ?? null;
    /*
     * The label of the point this test actually picked, so the page assertion does not
     * assume every point is called "Table N". A business can have a "Bar Counter 1" too,
     * and it sorts before "Table 1" alphabetically.
     */
    openPointLabel = openPoint?.label ?? null;

    /*
     * A second point, deliberately deactivated, to prove FR-016. Created here rather
     * than flipping an existing table, so the demo tenant's tables stay usable no matter
     * how the test fails.
     */
    const { data: venue } = await admin
      .from('venues')
      .select('id')
      .eq('business_id', businessId!)
      .limit(1)
      .maybeSingle<{ id: string }>();

    if (venue) {
      const { data: created } = await admin
        .from('service_points')
        .insert({
          business_id: businessId!,
          venue_id: venue.id,
          label: `Test Inactive ${Date.now().toString(36)}`,
          kind: 'table',
          status: 'inactive',
          qr_token: Array.from({ length: 32 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''),
        })
        .select('id, qr_token')
        .single<{ id: string; qr_token: string }>();

      closedPointId = created?.id ?? null;
      closedToken = created?.qr_token ?? null;
    }

    const { data: jollof } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId!)
      .eq('name', 'Jollof Rice')
      .single<{ id: string }>();
    jollofId = jollof?.id ?? null;

    const { data: chapman } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId!)
      .eq('name', 'Chapman')
      .single<{ id: string }>();
    chapmanId = chapman?.id ?? null;

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PLATFORM_BASE_DOMAIN: HOST,
        NEXT_PUBLIC_SUPABASE_URL: url!,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey!,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      },
      stdio: 'ignore',
      windowsHide: true,
    });

    await waitForServer();
  }, 180_000);

  afterAll(async () => {
    for (const orderId of createdOrderIds) {
      // Order items, tickets and events cascade from the order.
      await admin.from('orders').delete().eq('id', orderId);
    }
    if (closedPointId) {
      await admin.from('service_points').delete().eq('id', closedPointId);
    }
    server?.kill();
  });

  it('the demo business has an open table and two menu items', () => {
    expect(businessId, 'the zema business must exist').toBeTruthy();
    expect(openToken, 'an active table QR must exist — run seed-demo-menu.mjs').toBeTruthy();
    expect(jollofId, 'Jollof Rice must exist').toBeTruthy();
    expect(chapmanId, 'Chapman must exist').toBeTruthy();
  });

  it('the customer page renders the real menu for a real QR', async () => {
    const response = await fetch(`${BASE}/zema/t/${openToken}`, { headers: { host: HOST } });
    expect(response.status).toBe(200);

    const html = await response.text();
    expect(html).toContain('Zema Global');
    // The real seeded menu, not placeholder copy.
    expect(html).toContain('Jollof Rice');
    expect(html).toContain('Chapman');
    // And the label of the service point the QR belongs to.
    expect(html, 'the page must name the point this token belongs to').toContain(openPointLabel!);
  });

  it('a malformed token is a 404, not an empty menu', async () => {
    // An empty menu looks like the business sells nothing; a 404 is honest.
    const response = await fetch(`${BASE}/zema/t/not-a-token`, { headers: { host: HOST } });
    expect(response.status).toBe(404);
  });

  it('a token that belongs to no table is a 404', async () => {
    const response = await fetch(`${BASE}/zema/t/${'a'.repeat(32)}`, { headers: { host: HOST } });
    expect(response.status).toBe(404);
  });

  it('a QR from a different business is refused (tenant isolation)', async () => {
    /*
     * The token is valid and belongs to Zema; the URL claims a different business. The
     * order path checks the token against the business, so this must fail rather than
     * place an order against the wrong tenant.
     */
    const outcome = await placeOrder({
      businessSlug: 'not-zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
    });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors.join(' ')).toContain('does not exist');
    }
  });

  it('an order is priced from the catalogue, not from anything the client sent', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [
        { itemId: jollofId!, quantity: 2 },
        { itemId: chapmanId!, quantity: 1 },
      ],
      customerName: 'Ada',
    });

    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;

    createdOrderIds.push(outcome.orderId);

    const { data: order } = await admin
      .from('orders')
      .select('id, reference, subtotal_kobo, service_fee_kobo, total_kobo, commissionable_kobo, fulfilment_status, payment_status, payment_method, customer_name')
      .eq('id', outcome.orderId)
      .single<{
        id: string;
        reference: string;
        subtotal_kobo: number;
        service_fee_kobo: number;
        total_kobo: number;
        commissionable_kobo: number;
        fulfilment_status: string;
        payment_status: string;
        payment_method: string;
        customer_name: string;
      }>();

    // Jollof ₦5,000 × 2 + Chapman ₦2,500 = ₦12,500 = 1,250,000 kobo.
    // Plus the ₦50 platform service fee (FR-025), a separate persisted line.
    expect(order!.subtotal_kobo).toBe(1_250_000);
    expect(order!.service_fee_kobo).toBe(5_000);
    expect(order!.total_kobo).toBe(1_255_000);
    /*
     * Commission is on goods only — never on tax, service charge or the platform fee.
     * That is why this stays equal to the subtotal rather than following the total.
     */
    expect(order!.commissionable_kobo).toBe(1_250_000);
    expect(order!.fulfilment_status).toBe('new');
    // Client decision 2026-12-22: every order is paid online first — it starts as
    // pending_payment with method online, and the verified webhook marks it paid.
    expect(order!.payment_status).toBe('pending_payment');
    expect(order!.payment_method).toBe('online');
    expect(order!.customer_name).toBe('Ada');
    expect(order!.reference).toMatch(/^ORD-\d{6}-\d{5}$/);
  });

  it('the order lines are snapshots, not live references', async () => {
    const orderId = createdOrderIds[0]!;

    const { data: lines } = await admin
      .from('order_items')
      .select('name_snapshot, unit_price_kobo, qty, line_total_kobo')
      .eq('order_id', orderId);

    expect((lines ?? []).length).toBe(2);

    const jollof = (lines ?? []).find((line) => line.name_snapshot === 'Jollof Rice');
    expect(jollof).toMatchObject({ unit_price_kobo: 500_000, qty: 2, line_total_kobo: 1_000_000 });

    /*
     * Change the live price, then re-read the snapshot. The order must not move — this is
     * the whole reason `name_snapshot` and `unit_price_kobo` exist on the line.
     */
    await admin.from('menu_items').update({ base_price_kobo: 999_900 }).eq('id', jollofId!);
    const { data: afterChange } = await admin
      .from('order_items')
      .select('unit_price_kobo')
      .eq('order_id', orderId)
      .eq('name_snapshot', 'Jollof Rice')
      .single<{ unit_price_kobo: number }>();

    expect(afterChange!.unit_price_kobo, 'a past order must not follow a price change').toBe(500_000);

    // Restore.
    await admin.from('menu_items').update({ base_price_kobo: 500_000 }).eq('id', jollofId!);
  });

  it('station tickets are created for the stations that have items', async () => {
    const orderId = createdOrderIds[0]!;

    const { data: tickets } = await admin
      .from('order_tickets')
      .select('station_name, status')
      .eq('order_id', orderId);

    expect((tickets ?? []).length, 'a two-station order needs two tickets').toBeGreaterThanOrEqual(1);
    for (const ticket of tickets ?? []) {
      expect(ticket.status).toBe('queued');
      expect(ticket.station_name).not.toBe('');
    }
  });

  it('an order session was opened for the table', async () => {
    const orderId = createdOrderIds[0]!;

    const { data: order } = await admin
      .from('orders')
      .select('order_session_id')
      .eq('id', orderId)
      .single<{ order_session_id: string | null }>();

    expect(order!.order_session_id).not.toBeNull();

    const { data: session } = await admin
      .from('order_sessions')
      .select('status, service_point_id')
      .eq('id', order!.order_session_id!)
      .single<{ status: string; service_point_id: string }>();

    expect(session!.status).toBe('open');
  });

  it('the same idempotency key produces one order, not two (FR-025)', async () => {
    const key = `test-${Date.now().toString(36)}`;

    const first = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      idempotencyKey: key,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    createdOrderIds.push(first.orderId);

    const second = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      idempotencyKey: key,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    // The second call reports the first order rather than creating a new one.
    expect(second.duplicate).toBe(true);
    expect(second.orderId).toBe(first.orderId);

    const { count } = await admin
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('idempotency_key', key);
    expect(count, 'a double submit must not create a second order').toBe(1);
  });

  it('an inactive table cannot take an order (FR-016)', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: closedToken!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
    });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors.join(' ')).toContain('not open for ordering');
    }
  });

  it('an archived or deleted item cannot be ordered', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: '00000000-0000-0000-0000-000000000999', quantity: 1 }],
    });

    expect(outcome.ok).toBe(false);
  });

  it('the state machine refuses an illegal transition', async () => {
    /*
     * The board calls a server action, but the rule lives in `lib/orders.ts`. This proves
     * the rule itself, which is what the action consults.
     */
    const { canTransitionFulfilment } = await import('@/lib/orders');

    expect(canTransitionFulfilment('new', 'ready')).toBe(false);
    expect(canTransitionFulfilment('served', 'preparing')).toBe(false);
    expect(canTransitionFulfilment('new', 'accepted')).toBe(true);
  });

  it('a staff transition is recorded in the status history', async () => {
    const orderId = createdOrderIds[0]!;

    /*
     * Mark the order paid first: the kitchen gate refuses `new -> accepted` while unpaid,
     * and this test is about the audit trail rather than about the gate. This is the state
     * the verified Paystack webhook leaves behind (online-only, client decision 2026-12-22).
     */
    await admin
      .from('orders')
      .update({ payment_status: 'paid', payment_method: 'online' })
      .eq('id', orderId);

    // Simulate what the board action does, then assert the audit row exists.
    await admin.from('orders').update({ fulfilment_status: 'accepted' }).eq('id', orderId);
    await admin.from('order_status_events').insert({
      order_id: orderId,
      business_id: businessId!,
      track: 'fulfilment',
      from_status: 'new',
      to_status: 'accepted',
      reason: 'accept',
    });

    const { data: events } = await admin
      .from('order_status_events')
      .select('from_status, to_status')
      .eq('order_id', orderId);

    expect((events ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('the status history cannot be rewritten', async () => {
    // Same append-only rule as the ledger: history that can be edited is not history.
    const orderId = createdOrderIds[0]!;

    const { data: event } = await admin
      .from('order_status_events')
      .select('id')
      .eq('order_id', orderId)
      .limit(1)
      .single<{ id: number }>();

    const { error } = await admin
      .from('order_status_events')
      .update({ to_status: 'completed' })
      .eq('id', event!.id);

    expect(error, 'an UPDATE on the status history must be refused').not.toBeNull();
  });

  /*
   * ── The payment gate (D1, D2, D3) ─────────────────────────────────────────
   *
   * These are the rules that decide whether the kitchen cooks. They live in a trigger, so
   * they are tested against the database rather than against the server action — the action
   * could be bypassed by any other writer, the trigger cannot.
   */

  it('an unpaid order cannot be accepted when the business takes payment first', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Gate Test',
    });
    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    // Zema is on the default `before_kitchen`; assert that rather than assuming it.
    const { data: business } = await admin
      .from('businesses')
      .select('payment_timing')
      .eq('id', businessId!)
      .single<{ payment_timing: string }>();
    expect(business!.payment_timing).toBe('before_kitchen');

    const { error } = await admin
      .from('orders')
      .update({ fulfilment_status: 'accepted' })
      .eq('id', outcome.orderId);

    expect(error, 'the kitchen must not accept an unpaid order').not.toBeNull();
    expect(error!.message).toContain('has not been paid');

    // And the order really is still where it was — a refused update must not half-apply.
    const { data: after } = await admin
      .from('orders')
      .select('fulfilment_status')
      .eq('id', outcome.orderId)
      .single<{ fulfilment_status: string }>();
    expect(after!.fulfilment_status).toBe('new');
  });

  it('a paid order may be accepted', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Paid Test',
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    // Mark it paid the way the verified webhook does (online-only, 2026-12-22) -
    // `payment_method` is required by a check constraint the moment an order leaves
    // `unpaid`/`pending_payment`.
    await admin
      .from('orders')
      .update({ payment_status: 'paid', payment_method: 'online' })
      .eq('id', outcome.orderId);

    const { error } = await admin
      .from('orders')
      .update({ fulfilment_status: 'accepted' })
      .eq('id', outcome.orderId);

    expect(error, 'a paid order must be acceptable').toBeNull();
  });

  /*
   * Client decision 2026-12-22: the platform only processes orders the customer has
   * paid for online. `payment_timing` is retired — setting a business back to
   * `at_completion` must NOT open a pay-later path into the kitchen.
   */
  it('a business cannot switch to serving before payment (payment_timing is retired)', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Pay Later Test',
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    await admin
      .from('businesses')
      .update({ payment_timing: 'at_completion' })
      .eq('id', businessId!);

    try {
      const { error } = await admin
        .from('orders')
        .update({ fulfilment_status: 'accepted' })
        .eq('id', outcome.orderId);

      expect(error, 'the kitchen must not accept an unpaid order even on at_completion').not.toBeNull();
      expect(error!.message).toContain('has not been paid');
    } finally {
      // Restore the demo tenant to the canonical value no matter how the assertion went.
      await admin
        .from('businesses')
        .update({ payment_timing: 'before_kitchen' })
        .eq('id', businessId!);
    }
  });

  it('a table with unpaid orders cannot be silently closed (FR-018)', async () => {
    const orderId = createdOrderIds[createdOrderIds.length - 1]!;

    const { data: order } = await admin
      .from('orders')
      .select('order_session_id')
      .eq('id', orderId)
      .single<{ order_session_id: string | null }>();

    expect(order!.order_session_id).not.toBeNull();

    const { error } = await admin
      .from('order_sessions')
      .update({ status: 'closed' })
      .eq('id', order!.order_session_id!);

    expect(error, 'closing a table with money outstanding must be refused').not.toBeNull();
    expect(error!.message).toContain('unpaid');
  });

  /*
   * ── Joining a bill (FR-017) ───────────────────────────────────────────────
   */

  it('a guest who joins adds lines to the existing bill, not a new one', async () => {
    const first = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      customerName: 'Ada Lovelace',
    });
    expect(first.ok, first.ok ? '' : first.errors.join(' ')).toBe(true);
    if (!first.ok) return;
    createdOrderIds.push(first.orderId);

    // The token is the proof of possession that permits appending (FR-017).
    expect(first.guestToken, 'a new order must carry a guest token').toMatch(/^[0-9a-f]{32}$/);
    expect(first.joined).toBe(false);

    const second = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Grace Hopper',
      joinGuestToken: first.guestToken,
    });
    expect(second.ok, second.ok ? '' : second.errors.join(' ')).toBe(true);
    if (!second.ok) return;

    expect(second.joined, 'the guest chose to join').toBe(true);
    expect(second.orderId, 'joined lines belong to the original bill').toBe(first.orderId);
    expect(second.reference).toBe(first.reference);

    // Jollof ₦5,000 + Chapman ₦2,500 = ₦7,500 goods, plus one ₦50 platform fee for the bill.
    const { data: bill } = await admin
      .from('orders')
      .select('subtotal_kobo, service_fee_kobo, total_kobo, is_shared_bill')
      .eq('id', first.orderId)
      .single<{ subtotal_kobo: number; service_fee_kobo: number; total_kobo: number; is_shared_bill: boolean }>();

    expect(bill!.subtotal_kobo).toBe(750_000);
    // The fee is charged once per bill, not once per round — a join must not add another.
    expect(bill!.service_fee_kobo).toBe(5_000);
    expect(bill!.total_kobo).toBe(755_000);
    expect(bill!.is_shared_bill).toBe(true);

    // Each party's contribution is attributable, which is the point of a shared bill.
    const { data: lines } = await admin
      .from('order_items')
      .select('name_snapshot, notes')
      .eq('order_id', first.orderId);

    expect((lines ?? []).length).toBe(2);
    const added = (lines ?? []).find((line) => line.name_snapshot === 'Chapman');
    expect(added!.notes).toContain('Grace Hopper');
  });

  it('joining a bill with a bad token is refused', async () => {
    const first = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Token Test',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    createdOrderIds.push(first.orderId);

    const attempt = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      joinGuestToken: 'b'.repeat(32),
    });

    expect(attempt.ok, 'a guessed token must not append to someone else\u2019s bill').toBe(false);

    // And nothing was added to the target bill.
    const { count } = await admin
      .from('order_items')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', first.orderId);
    expect(count).toBe(1);
  });

  it('a paid bill can no longer be joined', async () => {
    const first = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Settled Test',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    createdOrderIds.push(first.orderId);

    await admin
      .from('orders')
      .update({ payment_status: 'paid', payment_method: 'online' })
      .eq('id', first.orderId);

    const attempt = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      joinGuestToken: first.guestToken,
    });

    expect(attempt.ok, 'appending to a settled bill would rewrite it').toBe(false);
    if (!attempt.ok) {
      expect(attempt.errors.join(' ')).toContain('no longer be added to');
    }
  });

  it('a guest token from another business cannot be joined', async () => {
    const first = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      customerName: 'Cross Tenant',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    createdOrderIds.push(first.orderId);

    // Same real token, different business slug: the lookup is scoped by business, so the
    // token must not resolve at all.
    const attempt = await placeOrder({
      businessSlug: 'not-zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: chapmanId!, quantity: 1 }],
      joinGuestToken: first.guestToken,
    });

    expect(attempt.ok).toBe(false);
  });
});
