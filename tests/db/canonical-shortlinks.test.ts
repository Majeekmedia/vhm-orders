/**
 * Live schema tests for canonical URLs and short links (FR-002a, FR-006a).
 *
 * Requires a reachable Supabase project; skipped when credentials are absent.
 * Run with `npm run test:db`.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let client: SupabaseClient;
const cleanupSlugs: string[] = [];

const testSlug = (suffix: string) => `zz-t-${suffix}-${Date.now().toString(36)}`;

async function makeBusiness(suffix: string) {
  const slug = testSlug(suffix);
  const { data, error } = await client
    .from('businesses')
    .insert({ slug, name: `Test ${suffix}` })
    .select()
    .single();
  expect(error, `creating business: ${error?.message}`).toBeNull();
  cleanupSlugs.push(slug);
  return data!;
}

describeIfConfigured('live schema — canonical URL', () => {
  beforeAll(() => {
    client = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const slug of cleanupSlugs) {
      await client.from('businesses').delete().eq('slug', slug);
    }
  });

  it('defaults a new business to path-canonical', async () => {
    const business = await makeBusiness('canon');
    expect(business.canonical_kind).toBe('path');
    expect(business.canonical_host).toBeNull();
  });

  it('refuses a custom_domain kind without a host', async () => {
    const slug = testSlug('nohost');
    const { error } = await client
      .from('businesses')
      .insert({ slug, name: 'Bad', canonical_kind: 'custom_domain' });
    expect(error).not.toBeNull();
  });

  it('refuses a canonical_host when the kind is not custom_domain', async () => {
    const slug = testSlug('strayhost');
    const { error } = await client
      .from('businesses')
      .insert({ slug, name: 'Bad', canonical_kind: 'path', canonical_host: 'order.x.com' });
    expect(error).not.toBeNull();
  });

  it('accepts a custom domain with a host', async () => {
    const slug = testSlug('custom');
    const { data, error } = await client
      .from('businesses')
      .insert({
        slug,
        name: 'Custom',
        canonical_kind: 'custom_domain',
        canonical_host: 'order.zemasbar.com',
      })
      .select()
      .single();
    expect(error, error?.message).toBeNull();
    cleanupSlugs.push(slug);
    expect(data!.canonical_host).toBe('order.zemasbar.com');
  });
});

describeIfConfigured('live schema — short links', () => {
  let businessId: string;

  beforeAll(async () => {
    client = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const business = await makeBusiness('links');
    businessId = business.id;
  });

  afterAll(async () => {
    await client.from('short_links').delete().eq('business_id', businessId);
    for (const slug of cleanupSlugs) {
      await client.from('businesses').delete().eq('slug', slug);
    }
  });

  it('creates an active alias', async () => {
    const key = `alias${Date.now().toString(36)}`;
    const { data, error } = await client
      .from('short_links')
      .insert({
        business_id: businessId,
        key,
        target_url: 'https://order.vhm.ng/zema',
      })
      .select()
      .single();
    expect(error, error?.message).toBeNull();
    expect(data!.is_active).toBe(true);
    expect(data!.hit_count).toBe(0);
  });

  it('rejects a key that shadows a platform path', async () => {
    for (const reserved of ['admin', 'api', 'staff', 's']) {
      const { error } = await client.from('short_links').insert({
        business_id: businessId,
        key: reserved,
        target_url: 'https://order.vhm.ng/zema',
      });
      expect(error, `key "${reserved}" must be rejected`).not.toBeNull();
    }
  });

  it('rejects a non-https target', async () => {
    const { error } = await client.from('short_links').insert({
      business_id: businessId,
      key: `insec${Date.now().toString(36)}`,
      target_url: 'http://order.vhm.ng/zema',
    });
    expect(error).not.toBeNull();
  });

  it('rejects an uppercase key', async () => {
    const { error } = await client.from('short_links').insert({
      business_id: businessId,
      key: 'BadKey',
      target_url: 'https://order.vhm.ng/zema',
    });
    expect(error).not.toBeNull();
  });

  it('allows only one ACTIVE alias per key', async () => {
    const key = `dupe${Date.now().toString(36)}`;
    const first = await client
      .from('short_links')
      .insert({ business_id: businessId, key, target_url: 'https://order.vhm.ng/zema' })
      .select()
      .single();
    expect(first.error, first.error?.message).toBeNull();

    const second = await client.from('short_links').insert({
      business_id: businessId,
      key,
      target_url: 'https://order.vhm.ng/other',
    });
    expect(second.error).not.toBeNull();

    // Disabling the first must free the key for reuse — that is what the partial
    // unique index is for, so a retired alias is not permanently burned.
    await client.from('short_links').update({ is_active: false }).eq('id', first.data!.id);
    const third = await client.from('short_links').insert({
      business_id: businessId,
      key,
      target_url: 'https://order.vhm.ng/third',
    });
    expect(third.error, third.error?.message).toBeNull();
  });

  it('increments the hit counter atomically', async () => {
    const key = `hit${Date.now().toString(36)}`;
    const { data } = await client
      .from('short_links')
      .insert({ business_id: businessId, key, target_url: 'https://order.vhm.ng/zema' })
      .select()
      .single();

    await client.rpc('increment_short_link_hit', { link_id: data!.id });
    await client.rpc('increment_short_link_hit', { link_id: data!.id });
    await client.rpc('increment_short_link_hit', { link_id: data!.id });

    const { data: after } = await client
      .from('short_links')
      .select('hit_count')
      .eq('id', data!.id)
      .single();

    expect(after!.hit_count).toBe(3);
  });
});
