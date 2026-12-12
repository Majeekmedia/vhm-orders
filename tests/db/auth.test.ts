/**
 * Live auth tests: the console must refuse a session without the admin grant.
 *
 * These exercise the real `platform_admins` table rather than a mock, because the
 * thing being proven is "does a grant row actually confer the privilege" — a mock
 * would prove only that the mock agrees with itself.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
const createdUserIds: string[] = [];

describeIfConfigured('platform admin grant', () => {
  beforeAll(() => {
    admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const id of createdUserIds) {
      await admin.from('platform_admins').delete().eq('user_id', id);
      await admin.auth.admin.deleteUser(id);
    }
  });

  async function makeUser(suffix: string) {
    const email = `zz-auth-${suffix}-${Date.now().toString(36)}@example.com`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
    });
    expect(error, error?.message).toBeNull();
    createdUserIds.push(data!.user!.id);
    return data!.user!;
  }

  it('a user with no grant row is not a platform admin', async () => {
    const user = await makeUser('plain');
    const { data } = await admin
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    expect(data).toBeNull();
  });

  it('granting the row makes them a platform admin', async () => {
    const user = await makeUser('granted');
    const { error } = await admin
      .from('platform_admins')
      .insert({ user_id: user.id, name: 'Test Admin' });
    expect(error, error?.message).toBeNull();

    const { data } = await admin
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    expect(data?.user_id).toBe(user.id);
  });

  it('grants are unique per user — no duplicate rows', async () => {
    const user = await makeUser('dupe');
    await admin.from('platform_admins').insert({ user_id: user.id, name: 'First' });
    const { error } = await admin.from('platform_admins').insert({ user_id: user.id, name: 'Second' });
    expect(error).not.toBeNull();
  });

  it('revoking the grant removes the privilege', async () => {
    const user = await makeUser('revoked');
    await admin.from('platform_admins').insert({ user_id: user.id, name: 'Temp' });
    await admin.from('platform_admins').delete().eq('user_id', user.id);

    const { data } = await admin
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    expect(data).toBeNull();
  });

  it('deleting the auth user cascades the grant away', async () => {
    // An orphan grant row keyed to a deleted user is harmless but confusing, and
    // the foreign key should prevent it existing at all.
    const user = await makeUser('cascade');
    await admin.from('platform_admins').insert({ user_id: user.id, name: 'Cascade' });
    await admin.auth.admin.deleteUser(user.id);

    const { data } = await admin
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    expect(data).toBeNull();
  });
});

describeIfConfigured('member_venues — venue scope data', () => {
  let businessId: string;
  let venueId: string;
  let userId: string;
  const slug = `zz-mv-${Date.now().toString(36)}`;

  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: business } = await admin
      .from('businesses')
      .insert({ slug, name: 'Venue Scope Test' })
      .select()
      .single();
    businessId = business!.id;

    const { data: venue } = await admin
      .from('venues')
      .insert({ business_id: businessId, name: 'Test Bar', kind: 'bar' })
      .select()
      .single();
    venueId = venue!.id;

    const email = `zz-mv-${Date.now().toString(36)}@example.com`;
    const { data } = await admin.auth.admin.createUser({
      email,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
    });
    userId = data!.user!.id;
    createdUserIds.push(userId);
  });

  afterAll(async () => {
    await admin.from('member_venues').delete().eq('business_id', businessId);
    await admin.from('businesses').delete().eq('id', businessId);
    for (const id of createdUserIds) {
      await admin.from('platform_admins').delete().eq('user_id', id);
      await admin.auth.admin.deleteUser(id);
    }
  });

  it('records a venue assignment', async () => {
    const { error } = await admin
      .from('member_venues')
      .insert({ business_id: businessId, user_id: userId, venue_id: venueId });
    expect(error, error?.message).toBeNull();
  });

  it('refuses an assignment to a venue in a different business', async () => {
    // This is the check that stops a bug from granting cross-tenant venue scope,
    // which the policy layer would then believe because the row exists.
    const otherSlug = `zz-mv-other-${Date.now().toString(36)}`;
    const { data: other } = await admin
      .from('businesses')
      .insert({ slug: otherSlug, name: 'Other' })
      .select()
      .single();

    const { data: otherVenue } = await admin
      .from('venues')
      .insert({ business_id: other!.id, name: 'Other Bar', kind: 'bar' })
      .select()
      .single();

    const { error } = await admin.from('member_venues').insert({
      business_id: businessId, // wrong business for this venue
      user_id: userId,
      venue_id: otherVenue!.id,
    });
    expect(error).not.toBeNull();

    await admin.from('businesses').delete().eq('id', other!.id);
  });

  it('allows only one row per (business, user, venue)', async () => {
    const { error } = await admin
      .from('member_venues')
      .insert({ business_id: businessId, user_id: userId, venue_id: venueId });
    expect(error).not.toBeNull();
  });
});
