/**
 * Live schema verification against the real database.
 *
 * These tests require a reachable Supabase project and are skipped when the
 * environment is absent, so `npm test` still works offline. They exist to prove
 * the migration actually produced the constraints we claim — a migration that
 * "ran successfully" is not evidence that the CHECK constraints work.
 *
 * Run with: npm run test:db
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const configured = Boolean(url && serviceKey);
const describeIfConfigured = configured ? describe : describe.skip;

let client: SupabaseClient;
const createdSlugs: string[] = [];

/** A slug unlikely to collide with anything, for cleanup purposes. */
const testSlug = (suffix: string) => `zz-test-${suffix}-${Date.now().toString(36)}`;

describeIfConfigured('live schema — tenancy', () => {
  beforeAll(() => {
    client = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const slug of createdSlugs) {
      await client.from('businesses').delete().eq('slug', slug);
    }
  });

  it('creates a business through the service client', async () => {
    const slug = testSlug('create');
    const { data, error } = await client
      .from('businesses')
      .insert({ slug, name: 'Test Business' })
      .select()
      .single();

    expect(error).toBeNull();
    expect(data?.slug).toBe(slug);
    expect(data?.status).toBe('pending'); // default, not 'active'
    expect(data?.service_fee_kobo).toBe(5000); // ₦50 default
    if (data) createdSlugs.push(slug);
  });

  it('rejects an uppercase slug at the database level', async () => {
    const { error } = await client
      .from('businesses')
      .insert({ slug: 'NotLowercase', name: 'Bad' });
    expect(error).not.toBeNull();
  });

  it('rejects a too-short slug at the database level', async () => {
    const { error } = await client.from('businesses').insert({ slug: 'ab', name: 'Bad' });
    expect(error).not.toBeNull();
  });

  it('rejects a slug with a leading hyphen at the database level', async () => {
    const { error } = await client.from('businesses').insert({ slug: '-bad', name: 'Bad' });
    expect(error).not.toBeNull();
  });

  it('enforces slug uniqueness', async () => {
    const slug = testSlug('unique');
    const first = await client.from('businesses').insert({ slug, name: 'First' }).select().single();
    expect(first.error).toBeNull();
    createdSlugs.push(slug);

    const second = await client.from('businesses').insert({ slug, name: 'Second' });
    expect(second.error).not.toBeNull();
  });

  it('generates a 32-character hex QR token, not a sequential id', async () => {
    const slug = testSlug('qr');
    const { data: business, error: bizErr } = await client
      .from('businesses')
      .insert({ slug, name: 'QR Test' })
      .select()
      .single();
    expect(bizErr).toBeNull();
    createdSlugs.push(slug);

    const { data: venue, error: venueErr } = await client
      .from('venues')
      .insert({ business_id: business!.id, name: 'Main Bar', kind: 'bar' })
      .select()
      .single();
    expect(venueErr).toBeNull();

    const { data: point, error: pointErr } = await client
      .from('service_points')
      .insert({ venue_id: venue!.id, business_id: business!.id, kind: 'table', label: 'Table 1' })
      .select()
      .single();

    expect(pointErr).toBeNull();
    expect(point!.qr_token).toMatch(/^[0-9a-f]{32}$/);

    /*
     * Client decision 2026-12-24: the QR code belongs to the VENUE. A venue created with
     * no service points must still get its own unguessable token, because that is the
     * one the owner prints.
     */
    expect(venue!.qr_token).toMatch(/^[0-9a-f]{32}$/);
    expect(venue!.qr_token).not.toBe(point!.qr_token);
  });

  it('syncs service_points.business_id from its venue, ignoring a wrong value', async () => {
    const slugA = testSlug('sync-a');
    const slugB = testSlug('sync-b');

    const { data: bizA } = await client.from('businesses').insert({ slug: slugA, name: 'A' }).select().single();
    const { data: bizB } = await client.from('businesses').insert({ slug: slugB, name: 'B' }).select().single();
    createdSlugs.push(slugA, slugB);

    const { data: venue } = await client
      .from('venues')
      .insert({ business_id: bizA!.id, name: 'Restaurant', kind: 'restaurant' })
      .select()
      .single();

    // Deliberately supply B's id; the trigger must overwrite it with A's.
    const { data: point, error } = await client
      .from('service_points')
      .insert({
        venue_id: venue!.id,
        business_id: bizB!.id,
        kind: 'table',
        label: 'Table 9',
      })
      .select()
      .single();

    expect(error).toBeNull();
    expect(point!.business_id).toBe(bizA!.id);
  });

  it('allows only one pending signup request per email', async () => {
    const email = `dup-${Date.now()}@example.com`;
    const first = await client
      .from('signup_requests')
      .insert({ business_name: 'A', contact_name: 'A', email, phone: '080' })
      .select()
      .single();
    expect(first.error).toBeNull();

    const second = await client
      .from('signup_requests')
      .insert({ business_name: 'B', contact_name: 'B', email, phone: '080' });
    expect(second.error).not.toBeNull();

    if (first.data) await client.from('signup_requests').delete().eq('id', first.data.id);
  });

  it('blocks UPDATE on the audit log', async () => {
    const { data: inserted } = await client
      .from('audit_log')
      .insert({ action: 'test.write', entity: 'test', entity_id: 'x' })
      .select()
      .single();

    expect(inserted).toBeTruthy();

    const { error } = await client
      .from('audit_log')
      .update({ action: 'tampered' })
      .eq('id', inserted!.id);

    // The append-only trigger must refuse this even for the service role.
    expect(error).not.toBeNull();
  });
});
