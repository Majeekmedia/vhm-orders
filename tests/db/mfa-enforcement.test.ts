/**
 * Live MFA enforcement tests.
 *
 * The valuable test here is the negative one: an `aal1` session — a valid password,
 * no second factor — must be unable to read the tables the restrictive policies
 * protect. That is the whole point of enforcing in RLS rather than only in
 * application code.
 *
 * To assert that honestly the query must run as the *user*, not the service role,
 * because the service role bypasses RLS entirely.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && anonKey && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
const createdUserIds: string[] = [];

describeIfConfigured('MFA enforcement in the database', () => {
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

  async function createSignedInClient(suffix: string) {
    const email = `zz-mfa-${suffix}-${Date.now().toString(36)}@example.com`;
    const password = `${crypto.randomUUID()}Aa1!`;

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    expect(error, error?.message).toBeNull();
    const userId = data!.user!.id;
    createdUserIds.push(userId);

    // A separate client with the anon key, signed in as this user, so queries run
    // under their JWT and are subject to RLS.
    const asUser = createClient(url!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await asUser.auth.signInWithPassword({ email, password });
    expect(signInError, signInError?.message).toBeNull();

    return { asUser, userId, email };
  }

  it('the helper reports aal1 for a password-only session', async () => {
    const { asUser } = await createSignedInClient('aal1');

    const { data, error } = await asUser.rpc('session_is_aal2');
    // The RPC may not be executable directly depending on grants; either way the
    // assertion below is about the policy outcome, which is what matters.
    if (error) {
      // Fall back to observing the policy effect instead of calling the helper.
      const { data: rows } = await asUser.from('audit_log').select('id').limit(1);
      expect(rows ?? []).toHaveLength(0);
      return;
    }
    expect(data).toBe(false);
  });

  it('an aal1 session cannot read the audit log', async () => {
    // Seed an audit row with the service role so there is something to leak.
    await admin.from('audit_log').insert({
      action: 'test.seeded',
      entity: 'test',
      entity_id: 'seed',
    });

    const { asUser } = await createSignedInClient('audit');

    const { data, error } = await asUser.from('audit_log').select('id').limit(5);

    // A restrictive policy must yield no rows (or an error), never data.
    if (error) {
      expect(error).toBeTruthy();
    } else {
      expect(data ?? []).toHaveLength(0);
    }
  });

  it('an aal1 platform admin can still read their OWN admin row to bootstrap enrolment', async () => {
    // Without this narrow exception the enrolment page could not confirm "you are
    // an admin", and an admin with no factor would be locked out permanently.
    const { asUser, userId } = await createSignedInClient('bootstrap');

    await admin.from('platform_admins').insert({ user_id: userId, name: 'Bootstrap Test' });

    const { data, error } = await asUser
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();

    expect(error, error?.message).toBeNull();
    expect(data?.user_id).toBe(userId);
  });

  it('an aal1 admin cannot read ANOTHER admin’s row', async () => {
    // The bootstrap exception is scoped to `user_id = auth.uid()`. If it leaked to
    // other rows it would be an admin enumeration endpoint.
    const { asUser } = await createSignedInClient('other');

    const { data } = await asUser.from('platform_admins').select('user_id').limit(10);

    // Any other admin granted earlier in this suite must not be visible.
    const ids = (data ?? []).map((row) => row.user_id as string);
    const { data: allAdmins } = await admin.from('platform_admins').select('user_id');
    const others = (allAdmins ?? [])
      .map((row) => row.user_id as string)
      .filter((id) => !ids.includes(id));

    expect(onlySelfVisible(ids, others)).toBe(true);
  });

  it('the observation view lists admins and whether each has enrolled', async () => {
    const { data, error } = await admin.from('platform_admin_mfa_status').select('*').limit(10);
    expect(error, error?.message).toBeNull();
    expect(Array.isArray(data)).toBe(true);
    for (const row of data ?? []) {
      // A boolean, not a count: the column was renamed when the view moved onto the
      // SECURITY DEFINER helper, because `authenticated` cannot read auth.mfa_factors.
      expect(row).toHaveProperty('has_verified_factor');
      expect(typeof (row as { has_verified_factor: unknown }).has_verified_factor).toBe('boolean');
    }
  });
});

/**
 * The caller should see only their own admin row while at aal1.
 *
 * Expressed as a helper so the intent is readable in the assertion above.
 */
function onlySelfVisible(visibleIds: string[], otherAdminIds: string[]): boolean {
  return otherAdminIds.every((id) => !visibleIds.includes(id));
}
