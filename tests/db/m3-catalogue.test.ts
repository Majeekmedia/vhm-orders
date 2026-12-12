/**
 * M3 catalogue — live database verification.
 *
 * A migration that "applied successfully" is not evidence that its constraints work.
 * Every test here tries to write something the schema is supposed to **refuse**, and
 * asserts the refusal. If a constraint is missing, the test fails by succeeding.
 *
 * Two of these are cross-tenant integrity checks. Those matter more than the rest:
 * they stop a write that would make a policy check later approve access to the wrong
 * tenant's data, and no application-level check could catch it afterwards.
 *
 * Run with: npm run test:db
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let client: SupabaseClient;

/** Businesses created by this run, deleted afterwards. */
const createdBusinessIds: string[] = [];

function tag(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function createBusiness(label: string): Promise<string> {
  const { data, error } = await client
    .from('businesses')
    .insert({ slug: `zz-m3-${label}-${tag()}`.slice(0, 40), name: `M3 ${label}`, status: 'active' })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  createdBusinessIds.push(data!.id);
  return data!.id;
}

async function createCategory(businessId: string, name = 'Mains'): Promise<string> {
  const { data, error } = await client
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
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const { data, error } = await client
    .from('menu_items')
    .insert({
      business_id: businessId,
      category_id: categoryId,
      name: 'Jollof Rice',
      base_price_kobo: 500_000,
      ...overrides,
    })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  return data!.id;
}

describeIfConfigured('M3 catalogue — schema constraints', () => {
  beforeAll(() => {
    client = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    // Roles and the catalogue cascade from the business row.
    for (const id of createdBusinessIds) {
      await client.from('businesses').delete().eq('id', id);
    }
  });

  it('creates a category and an item', async () => {
    const businessId = await createBusiness('basic');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId);

    const { data } = await client
      .from('menu_items')
      .select('name, base_price_kobo, status, is_stock_tracked')
      .eq('id', itemId)
      .single();

    expect(data).toMatchObject({
      name: 'Jollof Rice',
      base_price_kobo: 500_000,
      status: 'active',
      is_stock_tracked: false,
    });
  });

  it('seeds exactly three default stations, once', async () => {
    const businessId = await createBusiness('stations');

    const first = await client.rpc('seed_default_stations', { target_business: businessId });
    expect(first.error, first.error?.message).toBeNull();
    expect(first.data).toBe(3);

    // Idempotent: a second call must not duplicate or un-rename anything.
    const second = await client.rpc('seed_default_stations', { target_business: businessId });
    expect(second.data).toBe(0);

    const { data: stations } = await client
      .from('stations')
      .select('name, slug')
      .eq('business_id', businessId)
      .order('sort_order');
    expect(stations?.map((s) => s.slug)).toEqual(['bar', 'kitchen', 'hotel-kitchen']);
  });

  it('refuses a negative price', async () => {
    const businessId = await createBusiness('negprice');
    const categoryId = await createCategory(businessId);

    const { error } = await client.from('menu_items').insert({
      business_id: businessId,
      category_id: categoryId,
      name: 'Bad',
      base_price_kobo: -1,
    });
    expect(error, 'a negative price must be refused').not.toBeNull();
  });

  it('refuses an absurd price, which is almost always kobo entered as naira', async () => {
    const businessId = await createBusiness('bigprice');
    const categoryId = await createCategory(businessId);

    const { error } = await client.from('menu_items').insert({
      business_id: businessId,
      category_id: categoryId,
      name: 'Typo',
      base_price_kobo: 5_000_000_000_000, // ₦50 billion
    });
    expect(error).not.toBeNull();
  });

  it('refuses a negative stock quantity', async () => {
    const businessId = await createBusiness('negstock');
    const categoryId = await createCategory(businessId);

    const { error } = await client.from('menu_items').insert({
      business_id: businessId,
      category_id: categoryId,
      name: 'Bad stock',
      base_price_kobo: 1000,
      is_stock_tracked: true,
      stock_qty: -1,
    });
    expect(error).not.toBeNull();
  });

  it('refuses a stock quantity on an untracked item', async () => {
    // An untracked item with stock 50 would let a reader think stock is enforced.
    const businessId = await createBusiness('untrackedstock');
    const categoryId = await createCategory(businessId);

    const { error } = await client.from('menu_items').insert({
      business_id: businessId,
      category_id: categoryId,
      name: 'Inconsistent',
      base_price_kobo: 1000,
      is_stock_tracked: false,
      stock_qty: 50,
    });
    expect(error).not.toBeNull();
  });

  it('allows only one default variant per item', async () => {
    const businessId = await createBusiness('variants');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId);

    const first = await client
      .from('menu_variants')
      .insert({ item_id: itemId, name: 'Half', is_default: true, price_delta_kobo: 0 });
    expect(first.error, first.error?.message).toBeNull();

    // A second default is a sibling-row conflict, so it needs a partial unique index.
    const second = await client
      .from('menu_variants')
      .insert({ item_id: itemId, name: 'Full', is_default: true, price_delta_kobo: 70_000 });
    expect(second.error, 'a second default variant must be refused').not.toBeNull();
  });

  it('allows several non-default variants', async () => {
    const businessId = await createBusiness('nondefault');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId);

    const { error } = await client.from('menu_variants').insert([
      { item_id: itemId, name: 'Small', is_default: false },
      { item_id: itemId, name: 'Medium', is_default: false },
    ]);
    expect(error, error?.message).toBeNull();
  });

  it('refuses a required modifier group that allows zero selections', async () => {
    // Unsatisfiable: the item could never be ordered.
    const businessId = await createBusiness('badgroup');
    const { error } = await client.from('modifier_groups').insert({
      business_id: businessId,
      name: 'Impossible',
      min_select: 0,
      max_select: 0,
      is_required: true,
    });
    expect(error).not.toBeNull();
  });

  it('refuses a max_select below min_select', async () => {
    const businessId = await createBusiness('maxmin');
    const { error } = await client.from('modifier_groups').insert({
      business_id: businessId,
      name: 'Broken range',
      min_select: 3,
      max_select: 1,
    });
    expect(error).not.toBeNull();
  });

  it('allows max_select of zero to mean unlimited', async () => {
    const businessId = await createBusiness('unlimited');
    const { error } = await client.from('modifier_groups').insert({
      business_id: businessId,
      name: 'Unlimited extras',
      min_select: 0,
      max_select: 0,
    });
    expect(error, error?.message).toBeNull();
  });
});

describeIfConfigured('M3 catalogue — cross-tenant integrity', () => {
  beforeAll(() => {
    client = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const id of createdBusinessIds) {
      await client.from('businesses').delete().eq('id', id);
    }
  });

  it("refuses an item whose category belongs to another business", async () => {
    const businessA = await createBusiness('xa');
    const businessB = await createBusiness('xb');
    const categoryOfB = await createCategory(businessB, 'B menu');

    const { error } = await client.from('menu_items').insert({
      business_id: businessA,
      category_id: categoryOfB,
      name: 'Smuggled item',
      base_price_kobo: 1000,
    });
    expect(error, 'cross-tenant category must be refused').not.toBeNull();
  });

  it("refuses an item whose station belongs to another business", async () => {
    const businessA = await createBusiness('sa');
    const businessB = await createBusiness('sb');
    await client.rpc('seed_default_stations', { target_business: businessB });

    const { data: station } = await client
      .from('stations')
      .select('id')
      .eq('business_id', businessB)
      .limit(1)
      .single<{ id: string }>();

    const categoryOfA = await createCategory(businessA);

    const { error } = await client.from('menu_items').insert({
      business_id: businessA,
      category_id: categoryOfA,
      station_id: station!.id,
      name: 'Wrong station',
      base_price_kobo: 1000,
    });
    expect(error, 'cross-tenant station must be refused').not.toBeNull();
  });

  it('refuses a venue_items row joining another business’s venue to this item', async () => {
    /*
     * The highest-risk join in the catalogue.
     *
     * A row here means "venue V sells item I at price P". If V and I belonged to
     * different businesses, a customer at V would be buying another business's item
     * — and every downstream policy check would compare against the venue's business
     * and correctly allow it.
     */
    const businessA = await createBusiness('va');
    const businessB = await createBusiness('vb');

    const categoryOfA = await createCategory(businessA);
    const itemOfA = await createItem(businessA, categoryOfA);

    const { data: venueOfB, error: venueError } = await client
      .from('venues')
      .insert({ business_id: businessB, name: 'B Venue', kind: 'bar' })
      .select('id')
      .single<{ id: string }>();
    expect(venueError, venueError?.message).toBeNull();

    const { error } = await client.from('venue_items').insert({
      venue_id: venueOfB!.id,
      item_id: itemOfA,
      is_available: true,
    });
    expect(error, 'cross-tenant venue/item must be refused').not.toBeNull();
  });

  it('allows a venue_items row within one business (FR-013)', async () => {
    const businessId = await createBusiness('sameok');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId);

    const { data: venue } = await client
      .from('venues')
      .insert({ business_id: businessId, name: 'Bar', kind: 'bar' })
      .select('id')
      .single<{ id: string }>();

    // A bar price override — the FR-013 acceptance criterion, at the data level.
    const { error } = await client.from('venue_items').insert({
      venue_id: venue!.id,
      item_id: itemId,
      is_available: true,
      price_override_kobo: 600_000,
    });
    expect(error, error?.message).toBeNull();
  });

  it("refuses attaching another business's modifier group to this item", async () => {
    const businessA = await createBusiness('ma');
    const businessB = await createBusiness('mb');

    const categoryOfA = await createCategory(businessA);
    const itemOfA = await createItem(businessA, categoryOfA);

    const { data: groupOfB } = await client
      .from('modifier_groups')
      .insert({ business_id: businessB, name: 'B extras', min_select: 0, max_select: 2 })
      .select('id')
      .single<{ id: string }>();

    const { error } = await client
      .from('item_modifier_groups')
      .insert({ item_id: itemOfA, group_id: groupOfB!.id });
    expect(error, 'cross-tenant modifier group must be refused').not.toBeNull();
  });
});

describeIfConfigured('M3 catalogue — stock adjustments are append-only', () => {
  beforeAll(() => {
    client = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const id of createdBusinessIds) {
      await client.from('businesses').delete().eq('id', id);
    }
  });

  it('records an adjustment with actor, delta and reason (FR-049)', async () => {
    const businessId = await createBusiness('stock');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId, {
      is_stock_tracked: true,
      stock_qty: 10,
      low_stock_threshold: 3,
    });

    const { error } = await client.from('stock_adjustments').insert({
      business_id: businessId,
      item_id: itemId,
      delta: -2,
      reason: 'wastage',
      note: 'Dropped a tray',
    });
    expect(error, error?.message).toBeNull();
  });

  it('refuses a delta of zero, which records nothing', async () => {
    const businessId = await createBusiness('stockzero');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId, { is_stock_tracked: true, stock_qty: 5 });

    const { error } = await client.from('stock_adjustments').insert({
      business_id: businessId,
      item_id: itemId,
      delta: 0,
      reason: 'count_correction',
    });
    expect(error).not.toBeNull();
  });

  it('refuses an unrecognised reason', async () => {
    const businessId = await createBusiness('stockreason');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId, { is_stock_tracked: true, stock_qty: 5 });

    const { error } = await client.from('stock_adjustments').insert({
      business_id: businessId,
      item_id: itemId,
      delta: -1,
      reason: 'because I felt like it',
    });
    expect(error).not.toBeNull();
  });

  it('refuses an UPDATE to a recorded adjustment', async () => {
    const businessId = await createBusiness('stockupd');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId, { is_stock_tracked: true, stock_qty: 5 });

    const { data: row } = await client
      .from('stock_adjustments')
      .insert({ business_id: businessId, item_id: itemId, delta: -1, reason: 'wastage' })
      .select('id')
      .single<{ id: string }>();

    // History that can be edited is not history.
    const { error } = await client
      .from('stock_adjustments')
      .update({ delta: -99 })
      .eq('id', row!.id);
    expect(error, 'an append-only table must refuse UPDATE').not.toBeNull();
  });

  it('refuses a DELETE of a recorded adjustment', async () => {
    const businessId = await createBusiness('stockdel');
    const categoryId = await createCategory(businessId);
    const itemId = await createItem(businessId, categoryId, { is_stock_tracked: true, stock_qty: 5 });

    const { data: row } = await client
      .from('stock_adjustments')
      .insert({ business_id: businessId, item_id: itemId, delta: 5, reason: 'delivery' })
      .select('id')
      .single<{ id: string }>();

    const { error } = await client.from('stock_adjustments').delete().eq('id', row!.id);
    expect(error, 'an append-only table must refuse DELETE').not.toBeNull();
  });
});
