/**
 * Order status events are append-only — but a deleted order may take its own history.
 *
 * ## The bug this pins
 *
 * `order_status_events_is_append_only()` refused ANY delete while the business exists.
 * Because `orders -> order_status_events` is ON DELETE CASCADE, deleting an order tried
 * to cascade into its own history and was refused — so an order could never be deleted
 * (and test cleanups silently failed). The Playwright E2E run on 2026-12-21 found it:
 * its `afterAll` left ORD-261221-00099 behind.
 *
 * The rule now mirrors the m3 `stock_adjustments` cascade fix:
 *   - DELETE refused while the owning order still exists (tampering)
 *   - DELETE allowed once the order is gone (cascade)
 *   - UPDATE always refused
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { placeOrder } from '@/lib/place-order';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
let businessId: string | null = null;
let openToken: string | null = null;
let openPointId: string | null = null;
let itemId: string | null = null;
const createdOrderIds: string[] = [];

describeIfConfigured('M6 — order status events cascade with their order', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string }>();
    businessId = business?.id ?? null;

    const { data: points } = await admin
      .from('service_points')
      .select('id, qr_token')
      .eq('business_id', businessId!)
      .eq('status', 'active')
      .limit(1);
    openToken = points?.[0]?.qr_token ?? null;
    openPointId = points?.[0]?.id ?? null;

    const { data: items } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId!)
      .eq('status', 'active')
      .eq('is_stock_tracked', false)
      .limit(1);
    itemId = items?.[0]?.id ?? null;
  });

  afterAll(async () => {
    for (const id of createdOrderIds) {
      await admin.from('orders').delete().eq('id', id);
    }
  });

  it('refuses deleting an event of an order that still exists (tampering guard holds)', async () => {
    const outcome = await placeOrder({
      businessSlug: 'zema',
      qrToken: openToken!,
      servicePointId: openPointId!,
      lines: [{ itemId: itemId!, quantity: 1 }],
      customerName: 'Cascade Guard',
    });
    expect(outcome.ok, outcome.ok ? '' : outcome.errors.join(' ')).toBe(true);
    if (!outcome.ok) return;
    createdOrderIds.push(outcome.orderId);

    const { data: event } = await admin
      .from('order_status_events')
      .select('id')
      .eq('order_id', outcome.orderId)
      .limit(1)
      .single<{ id: number }>();

    const { error } = await admin.from('order_status_events').delete().eq('id', event!.id);
    expect(error, 'an event of a live order must not be deletable').not.toBeNull();
    expect(error?.message).toContain('append-only');
  });

  it('an UPDATE on the status history is always refused', async () => {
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

    expect(error, 'an UPDATE must always be refused').not.toBeNull();
  });

  it('deleting the order cascades to its status events', async () => {
    const orderId = createdOrderIds[0]!;

    // The order has at least one status event (written by placeOrder).
    const { count: before } = await admin
      .from('order_status_events')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', orderId);
    expect(before, 'the order should have a status event to cascade').toBeGreaterThan(0);

    const { error } = await admin.from('orders').delete().eq('id', orderId);
    expect(error, 'deleting the order must be allowed and cascade to its events').toBeNull();

    const { count: after } = await admin
      .from('order_status_events')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', orderId);
    expect(after, 'the events must be gone with the order').toBe(0);
  });
});
