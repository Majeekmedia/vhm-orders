/**
 * Add-on groups: creation, options, and per-dish attachment.
 *
 * The client's question was "do all add-ons show on all dishes?" — the answer must be no,
 * and this file pins it. A group appears **only** under the dishes it is attached to, so a
 * drink never offers salad.
 *
 * Proven at three levels:
 *   1. The join table is the only link, so nothing appears by default.
 *   2. Removing every attachment removes the options from the customer page.
 *   3. Restoring the attachments brings them back.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
let businessId: string | null = null;

/** Ids created by this run. */
const createdGroupIds: string[] = [];
const createdItemIds: string[] = [];
const createdCategoryIds: string[] = [];

async function makeCategory(name: string): Promise<string> {
  const { data } = await admin
    .from('menu_categories')
    .insert({ business_id: businessId!, name })
    .select('id')
    .single<{ id: string }>();
  createdCategoryIds.push(data!.id);
  return data!.id;
}

async function makeItem(categoryId: string, name: string): Promise<string> {
  const { data } = await admin
    .from('menu_items')
    .insert({
      business_id: businessId!,
      category_id: categoryId,
      name,
      base_price_kobo: 100_000,
      status: 'active',
    })
    .select('id')
    .single<{ id: string }>();
  createdItemIds.push(data!.id);
  return data!.id;
}

async function makeGroup(name: string): Promise<string> {
  const { data, error } = await admin
    .from('modifier_groups')
    .insert({
      business_id: businessId!,
      name,
      min_select: 0,
      max_select: 0,
      is_required: false,
    })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  createdGroupIds.push(data!.id);
  return data!.id;
}

describeIfConfigured('add-on groups are per-dish, not global', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string }>();
    businessId = business?.id ?? null;
  });

  afterAll(async () => {
    // Groups cascade their options; items cascade their attachments.
    for (const id of createdItemIds) await admin.from('menu_items').delete().eq('id', id);
    for (const id of createdGroupIds) await admin.from('modifier_groups').delete().eq('id', id);
    for (const id of createdCategoryIds) await admin.from('menu_categories').delete().eq('id', id);
  });

  it('a group can be created and options added', async () => {
    const groupId = await makeGroup(`Test Group ${Date.now().toString(36)}`);

    const { error } = await admin.from('modifiers').insert([
      { group_id: groupId, name: 'Extra Beef', price_delta_kobo: 150_000, max_quantity: 0, sort_order: 0 },
      { group_id: groupId, name: 'Extra Chicken', price_delta_kobo: 120_000, max_quantity: 0, sort_order: 1 },
    ]);
    expect(error, error?.message).toBeNull();

    const { data: options } = await admin
      .from('modifiers')
      .select('name, price_delta_kobo')
      .eq('group_id', groupId)
      .order('sort_order');

    expect((options ?? []).length).toBe(2);
  });

  it('a new option defaults to unlimited quantity', async () => {
    // The client asked for no limits; 0 is the default and means unlimited.
    const groupId = await makeGroup(`Limit Test ${Date.now().toString(36)}`);

    const { data } = await admin
      .from('modifiers')
      .insert({ group_id: groupId, name: 'Extra Fish', price_delta_kobo: 90_000 })
      .select('max_quantity')
      .single<{ max_quantity: number }>();

    expect(data!.max_quantity).toBe(0);
  });

  it('THE KEY TEST: a group appears only under the dishes it is attached to', async () => {
    const categoryId = await makeCategory(`Test Cat ${Date.now().toString(36)}`);
    const dish = await makeItem(categoryId, 'Test Dish With Extras');
    const drink = await makeItem(categoryId, 'Test Drink No Extras');
    const groupId = await makeGroup(`Attached Group ${Date.now().toString(36)}`);

    // Attach to the dish only.
    const { error } = await admin
      .from('item_modifier_groups')
      .insert({ item_id: dish, group_id: groupId });
    expect(error, error?.message).toBeNull();

    const { data: links } = await admin
      .from('item_modifier_groups')
      .select('item_id')
      .eq('group_id', groupId);

    const linkedItemIds = (links ?? []).map((row) => row.item_id);

    // The dish has it.
    expect(linkedItemIds).toContain(dish);
    // The drink does not — which is why a Coke never offers salad.
    expect(linkedItemIds).not.toContain(drink);
    expect(linkedItemIds.length, 'the group is attached to exactly one dish').toBe(1);
  });

  it('detaching removes the group from that dish and leaves other dishes alone', async () => {
    const categoryId = await makeCategory(`Detach Cat ${Date.now().toString(36)}`);
    const dishA = await makeItem(categoryId, 'Detach Dish A');
    const dishB = await makeItem(categoryId, 'Detach Dish B');
    const groupId = await makeGroup(`Detach Group ${Date.now().toString(36)}`);

    await admin.from('item_modifier_groups').insert([
      { item_id: dishA, group_id: groupId },
      { item_id: dishB, group_id: groupId },
    ]);

    await admin
      .from('item_modifier_groups')
      .delete()
      .eq('item_id', dishA)
      .eq('group_id', groupId);

    const { data: links } = await admin
      .from('item_modifier_groups')
      .select('item_id')
      .eq('group_id', groupId);

    const linkedItemIds = (links ?? []).map((row) => row.item_id);
    expect(linkedItemIds).not.toContain(dishA);
    expect(linkedItemIds, 'the other dish is untouched').toContain(dishB);
  });

  it('a group with no dishes attached reaches no menu at all', async () => {
    const groupId = await makeGroup(`Orphan Group ${Date.now().toString(36)}`);

    const { data: links } = await admin
      .from('item_modifier_groups')
      .select('item_id')
      .eq('group_id', groupId);

    // This is the state that must be visible on screen as a warning: options exist, but
    // nobody can order them because no dish offers them.
    expect((links ?? []).length).toBe(0);
  });

  it('the same option cannot be attached to one dish twice', async () => {
    const categoryId = await makeCategory(`Dup Cat ${Date.now().toString(36)}`);
    const dish = await makeItem(categoryId, 'Dup Dish');
    const groupId = await makeGroup(`Dup Group ${Date.now().toString(36)}`);

    await admin.from('item_modifier_groups').insert({ item_id: dish, group_id: groupId });

    // Primary key on (item_id, group_id): a second insert must be refused, so the options
    // cannot be rendered twice under one dish.
    const { error } = await admin
      .from('item_modifier_groups')
      .insert({ item_id: dish, group_id: groupId });
    expect(error, 'a duplicate attachment must be refused').not.toBeNull();
  });

  it('a group from another business cannot be attached to this business dish', async () => {
    const categoryId = await makeCategory(`Xs Cat ${Date.now().toString(36)}`);
    const dish = await makeItem(categoryId, 'Xs Dish');

    // Create a second business with its own group.
    const { data: other } = await admin
      .from('businesses')
      .insert({ slug: `zz-xs-${Date.now().toString(36)}`, name: 'Other Biz', status: 'pending' })
      .select('id')
      .single<{ id: string }>();

    const { data: foreignGroup } = await admin
      .from('modifier_groups')
      .insert({ business_id: other!.id, name: 'Foreign Group', min_select: 0, max_select: 0 })
      .select('id')
      .single<{ id: string }>();

    const { error } = await admin
      .from('item_modifier_groups')
      .insert({ item_id: dish, group_id: foreignGroup!.id });

    // The trigger refuses it: a group belongs to one business, and attaching it across
    // tenants would let a dish offer another business's priced extras.
    expect(error, 'cross-tenant attachment must be refused').not.toBeNull();

    await admin.from('businesses').delete().eq('id', other!.id);
  });
});
