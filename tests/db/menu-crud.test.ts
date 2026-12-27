/**
 * Menu management against the real database (FR-010, FR-011).
 *
 * Client feedback 2026-12-27 was that a business owner could not edit or delete menu
 * items, categories or variants, and could not manage an item's variants without
 * leaving the menu page. The screens now exist; this file proves the data layer
 * underneath them behaves the way the messages promise, because a delete button that
 * survives in the UI while failing in the database is the bug the owner reported.
 *
 * Four claims, each checked against the live schema:
 *
 *   1. **A category with items cannot be deleted.** `menu_items.category_id` is
 *      `on delete restrict`, so the action must refuse with a sentence naming the
 *      count - not let Postgres raise a constraint error nobody can read.
 *   2. **A category that is empty deletes.** Otherwise the rule in (1) would make
 *      every category permanent once it ever held a dish.
 *   3. **An item with stock history cannot be deleted, but an item without it can.**
 *      `stock_adjustments` is append-only while the business exists; the action has
 *      to say "archive it instead" rather than "record a correcting entry".
 *   4. **Deleting an item keeps the past order readable.** `order_items` snapshots the
 *      name and price and nulls `item_id`; the line must survive the delete intact.
 *
 * A THROWAWAY business is used throughout and removed afterwards. No existing
 * business, and in particular no live tenant, is touched.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
const createdBusinessIds: string[] = [];

const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function createBusiness(suffix: string): Promise<string> {
  const { data, error } = await admin
    .from('businesses')
    .insert({
      slug: `zz-mcrud-${suffix}-${tag()}`.slice(0, 40),
      name: `Menu Crud ${suffix}`,
      status: 'active',
    })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  createdBusinessIds.push(data!.id);
  return data!.id;
}

async function createCategory(businessId: string, name: string): Promise<string> {
  const { data, error } = await admin
    .from('menu_categories')
    .insert({ business_id: businessId, name })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  return data!.id;
}

async function createItem(
  businessId: string,
  categoryId: string,
  name: string,
): Promise<string> {
  const { data, error } = await admin
    .from('menu_items')
    .insert({
      business_id: businessId,
      category_id: categoryId,
      name,
      base_price_kobo: 250_000,
    })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  return data!.id;
}

describeIfConfigured('Menu management — deleting and editing catalogue rows', () => {
  beforeAll(() => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
  });

  afterAll(async () => {
    for (const id of createdBusinessIds) {
      const { error } = await admin.from('businesses').delete().eq('id', id);
      if (error) console.error('[menu-crud] cleanup failed', id, error.code);
    }
  });

  it('refuses to delete a category that still has items, and allows it once empty', async () => {
    const businessId = await createBusiness('catrefuse');
    const categoryId = await createCategory(businessId, 'Mains');
    const itemId = await createItem(businessId, categoryId, 'Jollof rice');

    // The constraint the action's message relies on. `on delete restrict` means the
    // delete fails while the dish points at this category.
    const { error: blocked } = await admin
      .from('menu_categories')
      .delete()
      .eq('id', categoryId);
    expect(blocked?.code, 'deleting a non-empty category must be refused').toBe('23503');

    // Move the item out, then the delete must succeed - the category is not permanent.
    const otherCategoryId = await createCategory(businessId, 'Starters');
    const { error: moveError } = await admin
      .from('menu_items')
      .update({ category_id: otherCategoryId })
      .eq('id', itemId);
    expect(moveError, moveError?.message).toBeNull();

    const { error: allowed } = await admin
      .from('menu_categories')
      .delete()
      .eq('id', categoryId);
    expect(allowed, allowed?.message).toBeNull();

    const { data: gone } = await admin
      .from('menu_categories')
      .select('id')
      .eq('id', categoryId)
      .maybeSingle<{ id: string }>();
    expect(gone).toBeNull();
  });

  it('refuses to delete an item that has stock history, and allows a plain one', async () => {
    const businessId = await createBusiness('stockhist');
    const categoryId = await createCategory(businessId, 'Drinks');
    const trackedItemId = await createItem(businessId, categoryId, 'Coke');
    const plainItemId = await createItem(businessId, categoryId, 'Fanta');

    // A tracked item with one adjustment is the shape the action refuses.
    await admin
      .from('menu_items')
      .update({ is_stock_tracked: true, stock_qty: 10 })
      .eq('id', trackedItemId);

    const { error: adjustError } = await admin.from('stock_adjustments').insert({
      business_id: businessId,
      item_id: trackedItemId,
      delta: 10,
      reason: 'delivery',
    });
    expect(adjustError, adjustError?.message).toBeNull();

    const { error: blocked } = await admin.from('menu_items').delete().eq('id', trackedItemId);
    // 23001 = restrict_violation, the append-only trigger on stock_adjustments.
    expect(blocked?.code, 'deleting an item with stock history must be refused').toBe('23001');
    expect(blocked?.message ?? '').toContain('stock_adjustments is append-only');

    // A plain item with no stock history deletes cleanly.
    const { error: allowed } = await admin.from('menu_items').delete().eq('id', plainItemId);
    expect(allowed, allowed?.message).toBeNull();

    // And the tracked item is still there, ready to be archived instead.
    const { data: stillThere } = await admin
      .from('menu_items')
      .select('id')
      .eq('id', trackedItemId)
      .maybeSingle<{ id: string }>();
    expect(stillThere, 'the refused item must still exist').toBeTruthy();
  });

  it('deletes an item and leaves its past order line readable', async () => {
    const businessId = await createBusiness('orderhist');
    const categoryId = await createCategory(businessId, 'Mains');
    const itemId = await createItem(businessId, categoryId, 'Grilled fish');

    // A venue, a service point, a session and an order - the minimum an order line
    // needs to exist. This is the arrangement a deleted dish has to survive.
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

    const session = await admin
      .from('order_sessions')
      .insert({
        business_id: businessId,
        venue_id: venue.data!.id,
        service_point_id: point.data!.id,
        status: 'open',
      })
      .select('id')
      .single<{ id: string }>();
    expect(session.error, session.error?.message).toBeNull();

    const order = await admin
      .from('orders')
      .insert({
        business_id: businessId,
        venue_id: venue.data!.id,
        service_point_id: point.data!.id,
        order_session_id: session.data!.id,
        channel: 'staff',
        fulfilment_status: 'served',
        payment_status: 'unpaid',
        subtotal_kobo: 250_000,
        total_kobo: 250_000,
      })
      .select('id')
      .single<{ id: string }>();
    expect(order.error, order.error?.message).toBeNull();

    const orderItem = await admin
      .from('order_items')
      .insert({
        order_id: order.data!.id,
        business_id: businessId,
        item_id: itemId,
        name_snapshot: 'Grilled fish',
        unit_price_kobo: 250_000,
        qty: 1,
        line_total_kobo: 250_000,
      })
      .select('id')
      .single<{ id: string }>();
    expect(orderItem.error, orderItem.error?.message).toBeNull();

    // Delete the dish. `order_items.item_id` is `on delete set null`, so the line stays.
    const { error: deleteError } = await admin.from('menu_items').delete().eq('id', itemId);
    expect(deleteError, deleteError?.message).toBeNull();

    const { data: line } = await admin
      .from('order_items')
      .select('id, item_id, name_snapshot, unit_price_kobo')
      .eq('id', orderItem.data!.id)
      .maybeSingle<{
        id: string;
        item_id: string | null;
        name_snapshot: string;
        unit_price_kobo: number;
      }>();

    expect(line, 'the order line must survive the item being deleted').toBeTruthy();
    expect(line!.item_id).toBeNull();
    expect(line!.name_snapshot).toBe('Grilled fish');
    expect(line!.unit_price_kobo).toBe(250_000);
  });

  it('archives an item so it disappears from the menu but keeps its row and variants', async () => {
    const businessId = await createBusiness('archive');
    const categoryId = await createCategory(businessId, 'Specials');
    const itemId = await createItem(businessId, categoryId, 'Seasonal platter');

    await admin.from('menu_variants').insert({
      item_id: itemId,
      name: 'Large',
      price_delta_kobo: 50_000,
      is_default: true,
    });

    const { error: archiveError } = await admin
      .from('menu_items')
      .update({ status: 'archived' })
      .eq('id', itemId);
    expect(archiveError, archiveError?.message).toBeNull();

    // The row is still there (so its history survives) ...
    const { data: archived } = await admin
      .from('menu_items')
      .select('id, status')
      .eq('id', itemId)
      .maybeSingle<{ id: string; status: string }>();
    expect(archived?.status).toBe('archived');

    // ... and its variant is still attached.
    const { data: variants } = await admin
      .from('menu_variants')
      .select('name')
      .eq('item_id', itemId);
    expect((variants ?? []).map((v) => v.name)).toEqual(['Large']);

    // The customer menu query excludes archived rows - the filter the owner relies on.
    const { data: visible } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId)
      .neq('status', 'archived');
    expect(visible ?? []).toHaveLength(0);
  });

  it('recategorises an item and moves it onto a station', async () => {
    const businessId = await createBusiness('move');
    const startersId = await createCategory(businessId, 'Starters');
    const mainsId = await createCategory(businessId, 'Mains');
    const itemId = await createItem(businessId, startersId, 'Puff puff');

    const station = await admin
      .from('stations')
      .insert({ business_id: businessId, name: 'Kitchen', slug: 'kitchen' })
      .select('id')
      .single<{ id: string }>();
    expect(station.error, station.error?.message).toBeNull();

    const { error: updateError } = await admin
      .from('menu_items')
      .update({ category_id: mainsId, station_id: station.data!.id })
      .eq('id', itemId);
    expect(updateError, updateError?.message).toBeNull();

    const { data: moved } = await admin
      .from('menu_items')
      .select('category_id, station_id')
      .eq('id', itemId)
      .maybeSingle<{ category_id: string; station_id: string | null }>();
    expect(moved?.category_id).toBe(mainsId);
    expect(moved?.station_id).toBe(station.data!.id);
  });

  it('edits a variant name and price delta in place', async () => {
    const businessId = await createBusiness('variant');
    const categoryId = await createCategory(businessId, 'Drinks');
    const itemId = await createItem(businessId, categoryId, 'Beer');

    const variant = await admin
      .from('menu_variants')
      .insert({ item_id: itemId, name: 'Bottle', price_delta_kobo: 0, is_default: true })
      .select('id')
      .single<{ id: string }>();
    expect(variant.error, variant.error?.message).toBeNull();

    const { error: updateError } = await admin
      .from('menu_variants')
      .update({ name: 'Large bottle', price_delta_kobo: 20_000 })
      .eq('id', variant.data!.id);
    expect(updateError, updateError?.message).toBeNull();

    const { data: updated } = await admin
      .from('menu_variants')
      .select('name, price_delta_kobo')
      .eq('id', variant.data!.id)
      .maybeSingle<{ name: string; price_delta_kobo: number }>();
    expect(updated?.name).toBe('Large bottle');
    expect(updated?.price_delta_kobo).toBe(20_000);
  });

  it('a category can be renamed and nested, but not nested when it has children', async () => {
    const businessId = await createBusiness('catshape');
    const drinksId = await createCategory(businessId, 'Drinks');
    const beerId = await createCategory(businessId, 'Beer');

    // Rename and nest under Drinks - one level is allowed.
    const { error: nestError } = await admin
      .from('menu_categories')
      .update({ name: 'Cold beer', parent_id: drinksId })
      .eq('id', beerId);
    expect(nestError, nestError?.message).toBeNull();

    // Now Drinks has a child, so Drinks itself cannot be nested under anything.
    const otherId = await createCategory(businessId, 'Other');
    const { error: depthError } = await admin
      .from('menu_categories')
      .update({ parent_id: otherId })
      .eq('id', drinksId);
    expect(depthError?.message ?? '', 'a parent with children cannot itself be nested')
      .toContain('sub-categories');
  });
});
