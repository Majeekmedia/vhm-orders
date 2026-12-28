/**
 * Bulk delete items and per-venue group visibility (client requests 2026-12-28).
 *
 * Two complaints from Alex, checked here against the real schema:
 *
 *   1. **Emptying a category meant deleting its dishes one at a time** — because a
 *      category with items cannot be deleted (`ON DELETE RESTRICT`). The bulk delete
 *      action removes several items in one statement; this proves the statement works
 *      for a mix of plain and stock-tracked items — the tracked one must be skipped,
 *      not fail the whole batch.
 *
 *   2. **A bar QR showed the restaurant's food** — every dish defaults to visible at
 *      every venue (`venue_items` is sparse), so a compound had to hide dishes one at a
 *      time. The bulk visibility action writes `venue_items` for a whole category or
 *      station; this proves both directions (hide a group, show it again) at the data
 *      layer, including keeping a venue price override.
 *
 * A THROWAWAY business is used throughout and deleted in afterAll.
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
      slug: `zz-bulk-${suffix}-${tag()}`.slice(0, 40),
      name: `Bulk ${suffix}`,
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
  stationId: string | null = null,
): Promise<string> {
  const { data, error } = await admin
    .from('menu_items')
    .insert({
      business_id: businessId,
      category_id: categoryId,
      name,
      base_price_kobo: 250_000,
      station_id: stationId,
    })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  return data!.id;
}

describeIfConfigured('Menu — bulk delete and per-venue group visibility', () => {
  beforeAll(() => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
  });

  afterAll(async () => {
    for (const id of createdBusinessIds) {
      const { error } = await admin.from('businesses').delete().eq('id', id);
      if (error) console.error('[bulk-menu] cleanup failed', id, error.code);
    }
  });

  it('deletes a batch of plain items in one statement, leaving other categories intact', async () => {
    const businessId = await createBusiness('batchdel');
    const drinksId = await createCategory(businessId, 'Drinks');
    const foodId = await createCategory(businessId, 'Food');
    const a = await createItem(businessId, drinksId, 'Coke');
    const b = await createItem(businessId, drinksId, 'Fanta');
    const keeper = await createItem(businessId, foodId, 'Jollof rice');

    const { error } = await admin
      .from('menu_items')
      .delete()
      .in('id', [a, b])
      .eq('business_id', businessId);
    expect(error, error?.message).toBeNull();

    const { data: remaining } = await admin
      .from('menu_items')
      .select('id')
      .eq('business_id', businessId);
    expect((remaining ?? []).map((row) => row.id)).toEqual([keeper]);

    // With the category emptied, deleting it now succeeds (the original Alex complaint).
    const { error: catError } = await admin.from('menu_categories').delete().eq('id', drinksId);
    expect(catError, catError?.message).toBeNull();
  });

  it('a batch containing a stock-tracked item cannot delete that item, so bulk must skip it', async () => {
    const businessId = await createBusiness('bulkstock');
    const categoryId = await createCategory(businessId, 'Drinks');
    const tracked = await createItem(businessId, categoryId, 'Tracked Coke');
    const plain = await createItem(businessId, categoryId, 'Plain Fanta');

    await admin
      .from('menu_items')
      .update({ is_stock_tracked: true, stock_qty: 5 })
      .eq('id', tracked);
    await admin.from('stock_adjustments').insert({
      business_id: businessId,
      item_id: tracked,
      delta: 5,
      reason: 'delivery',
    });

    // A single delete of the whole batch would be refused by the append-only trigger
    // (the row with history raises 23001, aborting the statement).
    const { error: batchError } = await admin
      .from('menu_items')
      .delete()
      .in('id', [tracked, plain]);
    expect(batchError?.code, 'a batch touching stock history is refused').toBe('23001');

    // Which is why the action splits the batch: delete the plain one first, then the
    // tracked one still exists to be archived.
    const { error: plainDelete } = await admin.from('menu_items').delete().eq('id', plain);
    expect(plainDelete, plainDelete?.message).toBeNull();

    const { data: still } = await admin
      .from('menu_items')
      .select('id')
      .eq('id', tracked)
      .maybeSingle<{ id: string }>();
    expect(still, 'the tracked item stays for archiving').toBeTruthy();
  });

  it('hides a whole category from a venue, and re-shows it, keeping a venue price', async () => {
    const businessId = await createBusiness('venuegroup');
    const drinksId = await createCategory(businessId, 'Drinks');
    const foodId = await createCategory(businessId, 'Food');
    const d1 = await createItem(businessId, drinksId, 'Coke');
    const d2 = await createItem(businessId, drinksId, 'Beer');
    const f1 = await createItem(businessId, foodId, 'Jollof');

    const { data: venue } = await admin
      .from('venues')
      .insert({ business_id: businessId, name: 'Bar', kind: 'bar' })
      .select('id')
      .single<{ id: string }>();
    expect(venue!.id).toBeTruthy();

    // A venue price on one drink — it must survive the group hide + show.
    await admin
      .from('venue_items')
      .upsert(
        { venue_id: venue!.id, item_id: d2, is_available: true, price_override_kobo: 300_000 },
        { onConflict: 'venue_id,item_id' },
      );

    // Hide the whole Drinks category at the Bar venue: one upsert for its dishes.
    const { error: hideError } = await admin.from('venue_items').upsert(
      [d1, d2].map((id) => ({
        venue_id: venue!.id,
        item_id: id,
        is_available: false,
        price_override_kobo: null,
      })),
      { onConflict: 'venue_id,item_id' },
    );
    expect(hideError, hideError?.message).toBeNull();

    // The customer menu resolver would now treat these as not_offered_at_venue, so they
    // are absent at the Bar (FR-013). Confirm the rows say so.
    const { data: hidden } = await admin
      .from('venue_items')
      .select('item_id, is_available')
      .eq('venue_id', venue!.id);
    expect(hidden).toHaveLength(2);
    expect(hidden!.every((row) => row.is_available === false)).toBe(true);

    // The Food dish has no row at all — the sparse default means "offered everywhere".
    const { data: foodOverrides } = await admin
      .from('venue_items')
      .select('item_id')
      .eq('venue_id', venue!.id)
      .eq('item_id', f1);
    expect(foodOverrides ?? []).toHaveLength(0);

    // Show the Drinks category at the Bar again, restoring the venue price on Beer.
    const { error: showError } = await admin.from('venue_items').upsert(
      [
        { venue_id: venue!.id, item_id: d1, is_available: true, price_override_kobo: null },
        { venue_id: venue!.id, item_id: d2, is_available: true, price_override_kobo: 300_000 },
      ],
      { onConflict: 'venue_id,item_id' },
    );
    expect(showError, showError?.message).toBeNull();

    const { data: shown } = await admin
      .from('venue_items')
      .select('item_id, is_available, price_override_kobo')
      .eq('venue_id', venue!.id)
      .eq('item_id', d2)
      .maybeSingle<{ item_id: string; is_available: boolean; price_override_kobo: number | null }>();
    expect(shown!.is_available).toBe(true);
    expect(shown!.price_override_kobo).toBe(300_000);
  });

  it('a station group hides only that station’s dishes at a venue', async () => {
    const businessId = await createBusiness('venuestation');
    const categoryId = await createCategory(businessId, 'All');
    const { data: barStation } = await admin
      .from('stations')
      .insert({ business_id: businessId, name: 'Bar', slug: 'bar' })
      .select('id')
      .single<{ id: string }>();
    const { data: kitchenStation } = await admin
      .from('stations')
      .insert({ business_id: businessId, name: 'Kitchen', slug: 'kitchen' })
      .select('id')
      .single<{ id: string }>();

    const drink = await createItem(businessId, categoryId, 'Beer', barStation!.id);
    const meal = await createItem(businessId, categoryId, 'Rice', kitchenStation!.id);

    const { data: venue } = await admin
      .from('venues')
      .insert({ business_id: businessId, name: 'Restaurant', kind: 'restaurant' })
      .select('id')
      .single<{ id: string }>();

    // Hide every dish made at the Bar station from the Restaurant venue.
    const { error } = await admin.from('venue_items').upsert(
      { venue_id: venue!.id, item_id: drink, is_available: false, price_override_kobo: null },
      { onConflict: 'venue_id,item_id' },
    );
    expect(error, error?.message).toBeNull();

    const { data: rows } = await admin
      .from('venue_items')
      .select('item_id')
      .eq('venue_id', venue!.id);
    expect((rows ?? []).map((row) => row.item_id)).toEqual([drink]);
    expect((rows ?? []).map((row) => row.item_id)).not.toContain(meal);
  });
});
