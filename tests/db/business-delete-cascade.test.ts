/**
 * Deleting a business takes all of its data - and nothing it must not take.
 *
 * Client request 2026-12-25: the platform console needs a way to delete a business
 * and everything it owns. Every tenant-owned table is `on delete cascade`, so the
 * delete is one statement - but two rules had to be checked against the real schema
 * before that statement could be trusted:
 *
 *   1. **Append-only history must not block the cascade.** `order_status_events`,
 *      `stock_adjustments`, `ledger_entries` and `platform_ledger_entries` already
 *      allow a cascade delete once the owning row is gone (m3 and m6 fixes). This
 *      test drives a business through all of them.
 *   2. **`audit_log` was the exception.** Its `business_id` is `on delete set null`
 *      by design (the platform keeps the record after the tenant is gone), but the
 *      append-only trigger refused every UPDATE - including the SET NULL itself. So
 *      deleting ANY business that had ever been audited (every provisioned one is)
 *      failed. Migration `20261241000000_audit_log_allow_business_unlink.sql` permits
 *      exactly that unlink and nothing else; this test proves both halves: the unlink
 *      succeeds, and every other audit mutation is still refused.
 *
 * A THROWAWAY business is used throughout. No existing business is touched.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
const createdBusinessIds: string[] = [];
const createdUserIds: string[] = [];

const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function createBusiness(suffix: string): Promise<string> {
  const { data, error } = await admin
    .from('businesses')
    .insert({
      slug: `zz-del-${suffix}-${tag()}`.slice(0, 40),
      name: `Delete Cascade ${suffix}`,
      status: 'active',
    })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  createdBusinessIds.push(data!.id);
  return data!.id;
}

/** A complete tenant graph, as close to a real trading business as a test can get. */
async function buildTenantGraph(businessId: string) {
  const role = await admin
    .from('roles')
    .insert({ business_id: businessId, name: 'Waiter', is_preset: true })
    .select('id')
    .single<{ id: string }>();
  expect(role.error, role.error?.message).toBeNull();

  const venue = await admin
    .from('venues')
    .insert({ business_id: businessId, name: 'Main', kind: 'restaurant' })
    .select('id')
    .single<{ id: string }>();
  expect(venue.error, venue.error?.message).toBeNull();

  const point = await admin
    .from('service_points')
    .insert({
      business_id: businessId,
      venue_id: venue.data!.id,
      kind: 'table',
      label: 'Table 1',
      status: 'active',
    })
    .select('id')
    .single<{ id: string }>();
  expect(point.error, point.error?.message).toBeNull();

  const station = await admin
    .from('stations')
    .insert({ business_id: businessId, name: 'Kitchen', slug: 'kitchen' })
    .select('id')
    .single<{ id: string }>();
  expect(station.error, station.error?.message).toBeNull();

  const category = await admin
    .from('menu_categories')
    .insert({ business_id: businessId, name: 'Mains', default_station_id: station.data!.id })
    .select('id')
    .single<{ id: string }>();
  expect(category.error, category.error?.message).toBeNull();

  const item = await admin
    .from('menu_items')
    .insert({
      business_id: businessId,
      category_id: category.data!.id,
      name: 'Jollof Rice',
      base_price_kobo: 500_000,
      station_id: station.data!.id,
      is_stock_tracked: true,
      stock_qty: 10,
    })
    .select('id')
    .single<{ id: string }>();
  expect(item.error, item.error?.message).toBeNull();

  const adjustment = await admin.from('stock_adjustments').insert({
    business_id: businessId,
    item_id: item.data!.id,
    delta: -1,
    reason: 'wastage',
  });
  expect(adjustment.error, adjustment.error?.message).toBeNull();

  const order = await admin
    .from('orders')
    .insert({
      business_id: businessId,
      venue_id: venue.data!.id,
      service_point_id: point.data!.id,
      channel: 'customer_qr',
      subtotal_kobo: 500_000,
      total_kobo: 500_000,
      commissionable_kobo: 500_000,
    })
    .select('id')
    .single<{ id: string }>();
  expect(order.error, order.error?.message).toBeNull();

  const orderItem = await admin.from('order_items').insert({
    order_id: order.data!.id,
    business_id: businessId,
    item_id: item.data!.id,
    name_snapshot: 'Jollof Rice',
    unit_price_kobo: 500_000,
    qty: 1,
    line_total_kobo: 500_000,
  });
  expect(orderItem.error, orderItem.error?.message).toBeNull();

  const event = await admin.from('order_status_events').insert({
    order_id: order.data!.id,
    business_id: businessId,
    track: 'fulfilment',
    from_status: 'new',
    to_status: 'accepted',
  });
  expect(event.error, event.error?.message).toBeNull();

  const wallet = await admin
    .from('wallets')
    .insert({ business_id: businessId })
    .select('id')
    .single<{ id: string }>();
  expect(wallet.error, wallet.error?.message).toBeNull();

  const ledger = await admin.from('ledger_entries').insert({
    wallet_id: wallet.data!.id,
    business_id: businessId,
    order_id: order.data!.id,
    entry_type: 'order_payment',
    amount_kobo: 500_000,
    balance_after_kobo: 500_000,
    memo: 'test',
    reference: `del-test-pay:${tag()}`,
  });
  expect(ledger.error, ledger.error?.message).toBeNull();

  const platformLedger = await admin.from('platform_ledger_entries').insert({
    business_id: businessId,
    order_id: order.data!.id,
    entry_type: 'commission_income',
    amount_kobo: 25_000,
    memo: 'test',
    reference: `del-test-platform:${tag()}`,
  });
  expect(platformLedger.error, platformLedger.error?.message).toBeNull();

  const invitation = await admin.from('invitations').insert({
    business_id: businessId,
    email: `zz-del-${tag()}@example.com`,
    display_name: 'Invitee',
    role_id: role.data!.id,
    token_hash: createHash('sha256').update(tag()).digest('hex'),
  });
  expect(invitation.error, invitation.error?.message).toBeNull();

  return { orderId: order.data!.id, itemId: item.data!.id, roleId: role.data!.id };
}

describeIfConfigured('Deleting a business cascades to all tenant data', () => {
  beforeAll(() => {
    admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const id of createdBusinessIds) {
      await admin.from('businesses').delete().eq('id', id);
    }
    for (const id of createdUserIds) {
      await admin.auth.admin.deleteUser(id);
    }
  });

  it('deletes every tenant row, keeps the audit row, and unlinks it from the business', async () => {
    const businessId = await createBusiness('full');
    const graph = await buildTenantGraph(businessId);

    // The audit record a provisioned business always has, plus one written by the
    // delete action itself.
    const { error: auditInsert } = await admin.from('audit_log').insert({
      business_id: businessId,
      action: 'business.activate',
      entity: 'business',
      entity_id: businessId,
    });
    expect(auditInsert, auditInsert?.message).toBeNull();

    const { error: deleteError } = await admin.from('businesses').delete().eq('id', businessId);
    expect(deleteError, deleteError?.message).toBeNull();

    // The business and every child row are gone.
    const remaining = await Promise.all([
      admin.from('businesses').select('id').eq('id', businessId),
      admin.from('venues').select('id').eq('business_id', businessId),
      admin.from('service_points').select('id').eq('business_id', businessId),
      admin.from('stations').select('id').eq('business_id', businessId),
      admin.from('menu_categories').select('id').eq('business_id', businessId),
      admin.from('menu_items').select('id').eq('business_id', businessId),
      admin.from('stock_adjustments').select('id').eq('business_id', businessId),
      admin.from('orders').select('id').eq('business_id', businessId),
      admin.from('order_items').select('id').eq('business_id', businessId),
      admin.from('order_status_events').select('id').eq('business_id', businessId),
      admin.from('wallets').select('id').eq('business_id', businessId),
      admin.from('ledger_entries').select('id').eq('business_id', businessId),
      admin.from('platform_ledger_entries').select('id').eq('business_id', businessId),
      admin.from('invitations').select('id').eq('business_id', businessId),
      admin.from('roles').select('id').eq('business_id', businessId),
    ]);
    for (const res of remaining) {
      expect(res.error, res.error?.message).toBeNull();
      expect(res.data ?? [], 'a tenant row survived the delete').toHaveLength(0);
    }

    // The order is gone too (it is not addressed by business_id only).
    const { data: orderRows } = await admin
      .from('orders')
      .select('id')
      .eq('id', graph.orderId);
    expect(orderRows ?? []).toHaveLength(0);

    // FR-062: the platform's audit records survive - unlinked, not erased.
    const { data: auditRows, error: auditError } = await admin
      .from('audit_log')
      .select('id, business_id, action, entity_id')
      .eq('entity_id', businessId)
      .returns<{ id: number; business_id: string | null; action: string; entity_id: string }[]>();
    expect(auditError, auditError?.message).toBeNull();

    // At least the row we inserted is still there, with the link cleared.
    const kept = (auditRows ?? []).filter((row) => row.action === 'business.activate');
    expect(kept.length).toBeGreaterThanOrEqual(1);
    expect(kept[0]!.business_id).toBeNull();
  });

  it('keeps the AUTH USER and only removes its business membership', async () => {
    const businessId = await createBusiness('member');
    const email = `zz-del-member-${tag()}@example.com`;
    const { data: createdUser, error: userError } = await admin.auth.admin.createUser({
      email,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
    });
    expect(userError, userError?.message).toBeNull();
    const userId = createdUser!.user!.id;
    createdUserIds.push(userId);

    const { data: role } = await admin
      .from('roles')
      .insert({ business_id: businessId, name: 'Waiter', is_preset: true })
      .select('id')
      .single<{ id: string }>();

    const { error: memberError } = await admin.from('business_members').insert({
      business_id: businessId,
      user_id: userId,
      role_id: role!.id,
      display_name: 'Staff',
      status: 'active',
    });
    expect(memberError, memberError?.message).toBeNull();

    const { error: deleteError } = await admin.from('businesses').delete().eq('id', businessId);
    expect(deleteError, deleteError?.message).toBeNull();

    const { data: members } = await admin
      .from('business_members')
      .select('id')
      .eq('business_id', businessId);
    expect(members ?? []).toHaveLength(0);

    // The sign-in account is NOT deleted by the tenant cascade.
    const { data: userAfter } = await admin.auth.admin.getUserById(userId);
    expect(userAfter?.user?.id).toBe(userId);
  });

  it('still refuses every other audit_log mutation (append-only holds)', async () => {
    const businessId = await createBusiness('auditstill');
    const { data: row, error: insertError } = await admin
      .from('audit_log')
      .insert({
        business_id: businessId,
        action: 'audit.test',
        entity: 'test',
        entity_id: businessId,
      })
      .select('id')
      .single<{ id: number }>();
    expect(insertError, insertError?.message).toBeNull();

    // Changing a field is still tampering.
    const edit = await admin.from('audit_log').update({ action: 'tampered' }).eq('id', row!.id);
    expect(edit.error, 'audit_log must still refuse content edits').not.toBeNull();

    // Clearing the business link BY HAND while the business exists is not the cascade.
    const unlink = await admin
      .from('audit_log')
      .update({ business_id: null })
      .eq('id', row!.id);
    expect(unlink.error, 'a manual unlink must be refused').not.toBeNull();

    // Deleting the row is still refused.
    const remove = await admin.from('audit_log').delete().eq('id', row!.id);
    expect(remove.error, 'audit_log must still refuse DELETE').not.toBeNull();
  });
});
