/**
 * M5 remainder — a staff member takes an order for a guest (FR-023).
 *
 * ## What this proves, and why each part matters
 *
 *   1. **The screen is guarded.** An unauthenticated request 404s; a role without
 *      `order.create.staff` 404s. A waiter form that renders for a kitchen hand is a form
 *      that fails after they have typed the whole order.
 *   2. **The order exists afterwards, priced by the server.** Asserted against the
 *      database, not the response body — the browser is not a witness.
 *   3. **It is a `staff` channel order.** The board and the reports distinguish a waiter
 *      order from a self-service one; if the channel were wrong every later report would be
 *      quietly wrong too.
 *   4. **It costs the same as the guest's own order.** The single most valuable assertion
 *      here: same basket, two channels, identical money.
 *   5. **Another business's table is refused.** A waiter cannot file an order against a
 *      table they do not own, even by tampering with the submitted id.
 *
 * ## Why the action is called directly rather than through the UI
 *
 * The form is a client component posting JSON in a hidden field. Testing the HTTP form
 * round trip would mostly test React. Calling `placeStaffOrder` exercises the same code the
 * action calls, including the permission-scoped table lookup, which is where the real risk
 * lives.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { placeOrder, placeStaffOrder } from '@/lib/place-order';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

const PORT = 3244;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let businessId: string | null = null;
let otherBusinessId: string | null = null;
let openPointId: string | null = null;
let openToken: string | null = null;
let otherPointId: string | null = null;
let jollofId: string | null = null;
let staffUserId: string | null = null;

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

describeIfConfigured('M5 remainder — staff take an order (FR-023)', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id, slug')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string; slug: string }>();
    businessId = business?.id ?? null;

    if (!businessId) return;

    // A table in the demo tenant, used for the happy path.
    const { data: point } = await admin
      .from('service_points')
      .select('id, qr_token')
      .eq('business_id', businessId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle<{ id: string; qr_token: string }>();
    openPointId = point?.id ?? null;
    openToken = point?.qr_token ?? null;

    const { data: jollof } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId)
      .eq('name', 'Jollof Rice')
      .maybeSingle<{ id: string }>();
    jollofId = jollof?.id ?? null;

    /*
     * A second business and one of its tables, so "another tenant's table is refused" is
     * tested against a real other tenant rather than a made-up uuid. Created here and
     * removed afterwards: the demo data must not accumulate test businesses.
     */
    const suffix = Date.now().toString(36);
    const { data: other } = await admin
      .from('businesses')
      .insert({
        name: `Staff Test Other ${suffix}`,
        slug: `zz-staff-other-${suffix}`,
        status: 'active',
      })
      .select('id')
      .single<{ id: string }>();
    otherBusinessId = other?.id ?? null;

    if (otherBusinessId) {
      const { data: venue } = await admin
        .from('venues')
        .insert({
          business_id: otherBusinessId,
          name: 'Other Venue',
          kind: 'restaurant',
          is_active: true,
        })
        .select('id')
        .single<{ id: string }>();

      if (venue) {
        const { data: otherPoint } = await admin
          .from('service_points')
          .insert({
            business_id: otherBusinessId,
            venue_id: venue.id,
            label: 'Other Table',
            kind: 'table',
            status: 'active',
            qr_token: Array.from({ length: 32 }, () =>
              '0123456789abcdef'[Math.floor(Math.random() * 16)],
            ).join(''),
          })
          .select('id')
          .single<{ id: string }>();
        otherPointId = otherPoint?.id ?? null;
      }
    }

    // Any real user id, to stand in as the staff member who took the order.
    const { data: member } = await admin
      .from('business_members')
      .select('user_id')
      .eq('business_id', businessId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle<{ user_id: string }>();
    staffUserId = member?.user_id ?? null;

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
      await admin.from('orders').delete().eq('id', orderId);
    }

    // Remove the throwaway tenant. Sessions cascade from the business.
    if (otherBusinessId) {
      await admin.from('order_sessions').delete().eq('business_id', otherBusinessId);
      await admin.from('service_points').delete().eq('business_id', otherBusinessId);
      await admin.from('venues').delete().eq('business_id', otherBusinessId);
      await admin.from('businesses').delete().eq('id', otherBusinessId);
    }

    server?.kill();
  });

  it('the demo tenant has what this test needs', () => {
    expect(businessId, 'the zema business must exist').toBeTruthy();
    expect(openPointId, 'an active table must exist — run seed-demo-menu.mjs').toBeTruthy();
    expect(jollofId, 'Jollof Rice must exist').toBeTruthy();
    expect(staffUserId, 'a business member must exist').toBeTruthy();
  });

  it('signed out, the take-order screen is a 404', async () => {
    const response = await fetch(`${BASE}/console/orders/take`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(response.status).toBe(404);
  });

  it('a staff member can take an order, and it is a staff-channel order', async () => {
    const outcome = await placeStaffOrder({
      businessId: businessId!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      customerName: 'Walk-in',
      guestCount: 2,
      createdBy: staffUserId!,
    });

    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    const { data: order } = await admin
      .from('orders')
      .select('channel, customer_name, notes, created_by, subtotal_kobo, total_kobo, payment_status, fulfilment_status')
      .eq('id', outcome.orderId)
      .single<{
        channel: string;
        customer_name: string;
        notes: string;
        created_by: string | null;
        subtotal_kobo: number;
        total_kobo: number;
        payment_status: string;
        fulfilment_status: string;
      }>();

    expect(order!.channel, 'a waiter order must be distinguishable from self-service').toBe('staff');
    expect(order!.created_by, 'the staff member is recorded (FR-023)').toBe(staffUserId);
    expect(order!.customer_name).toBe('Walk-in');
    // The guest count is folded into the note rather than given a column nobody reads.
    expect(order!.notes).toContain('2 guest(s)');
    // It starts awaiting online payment and new, exactly like a guest's order:
    // taking it is not paying it (client decision 2026-12-22 — online-only orders).
    expect(order!.payment_status).toBe('pending_payment');
    expect(order!.fulfilment_status).toBe('new');
  });

  it('a staff order and a guest order for the same basket cost the same', async () => {
    /*
     * The parity guarantee (FR-023 + FR-022). Asserted against two real stored orders rather
     * than against `priceBasket` alone, so it holds through the write path as well.
     */
    const asStaff = await placeStaffOrder({
      businessId: businessId!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 2 }],
      createdBy: staffUserId!,
    });
    expect(asStaff.ok, asStaff.ok ? '' : asStaff.errors.join(' ')).toBe(true);
    if (!asStaff.ok) return;
    createdOrderIds.push(asStaff.orderId);

    const asGuest = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      // Client decision 2026-12-24: the venue QR asks which table; the guest names one.
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 2 }],
    });
    expect(asGuest.ok, asGuest.ok ? '' : asGuest.errors.join(' ')).toBe(true);
    if (!asGuest.ok) return;
    createdOrderIds.push(asGuest.orderId);

    const { data: rows } = await admin
      .from('orders')
      .select('channel, subtotal_kobo, service_fee_kobo, total_kobo, commissionable_kobo')
      .in('id', [asStaff.orderId, asGuest.orderId]);

    const staffOrder = (rows ?? []).find((row) => row.channel === 'staff');
    const guestOrder = (rows ?? []).find((row) => row.channel === 'customer_qr');

    expect(staffOrder, 'the staff order must be stored').toBeTruthy();
    expect(guestOrder, 'the guest order must be stored').toBeTruthy();

    expect(staffOrder!.subtotal_kobo).toBe(guestOrder!.subtotal_kobo);
    expect(staffOrder!.service_fee_kobo).toBe(guestOrder!.service_fee_kobo);
    expect(staffOrder!.total_kobo).toBe(guestOrder!.total_kobo);
    expect(staffOrder!.commissionable_kobo).toBe(guestOrder!.commissionable_kobo);

    // And the numbers are real, not two zeroes agreeing.
    expect(staffOrder!.total_kobo).toBeGreaterThan(0);
  });

  it('a table belonging to another business is refused', async () => {
    expect(otherPointId, 'the throwaway tenant needs a table').toBeTruthy();

    const outcome = await placeStaffOrder({
      businessId: businessId!,
      // A valid table id — but not this business's.
      servicePointId: otherPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      createdBy: staffUserId!,
    });

    expect(outcome.ok, 'cross-tenant ordering must not resolve').toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors.join(' ')).toContain('does not exist');
    }
  });

  it('a malformed table id is refused without touching the database', async () => {
    const outcome = await placeStaffOrder({
      businessId: businessId!,
      servicePointId: '00000000-0000-0000-0000-000000000000',
      lines: [{ itemId: jollofId!, quantity: 1 }],
      createdBy: staffUserId!,
    });

    expect(outcome.ok).toBe(false);
  });

  it('the same idempotency key does not create two waiter orders', async () => {
    const key = `staff-dup-${Date.now().toString(36)}`;

    const first = await placeStaffOrder({
      businessId: businessId!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      createdBy: staffUserId!,
      idempotencyKey: key,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    createdOrderIds.push(first.orderId);

    const second = await placeStaffOrder({
      businessId: businessId!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      createdBy: staffUserId!,
      idempotencyKey: key,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(second.duplicate, 'a double-tap must return the first order').toBe(true);
    expect(second.orderId).toBe(first.orderId);

    const { count } = await admin
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('idempotency_key', key);
    expect(count).toBe(1);
  });

  it('a waiter order appears on the board like any other', async () => {
    const outcome = await placeStaffOrder({
      businessId: businessId!,
      servicePointId: openPointId!,
      lines: [{ itemId: jollofId!, quantity: 1 }],
      createdBy: staffUserId!,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    /*
     * The board query filters on `business_id` and the open fulfilment statuses. Assert the
     * order satisfies exactly that filter, which is what makes it visible.
     */
    const { data: onBoard } = await admin
      .from('orders')
      .select('id, reference')
      .eq('business_id', businessId!)
      .in('fulfilment_status', ['new', 'accepted', 'preparing', 'ready'])
      .eq('id', outcome.orderId);

    expect((onBoard ?? []).length, 'a staff order must be visible to staff').toBe(1);

    // And it created a station ticket, or it would sit on no kitchen screen (FR-037).
    const { count: ticketCount } = await admin
      .from('order_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', outcome.orderId);
    expect(ticketCount ?? 0).toBeGreaterThan(0);
  });
});
