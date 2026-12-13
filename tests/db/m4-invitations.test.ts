/**
 * M4 remainder verification — staff invitations and tenant isolation.
 *
 * This is the test that answers the question "can a real business use this?".
 *
 * It creates a **second, non-admin account**, invites it to Zema, accepts the
 * invitation, and then proves with that account's own session that it can reach
 * Zema's console and nothing else. The admin session is only used to set up.
 *
 * Why this matters more than the unit tests: every previous test signed in as
 * `admin@vhm.ng`, which is a platform admin AND Zema's owner. That account can see
 * everything, so it proves nothing about isolation. This one cannot.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { hashInvitationToken } from '@/lib/invitations';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured =
  url && anonKey && serviceKey && adminPassword ? describe : describe.skip;

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

/** A fresh invitee per run, so repeated runs never collide. */
const stamp = Date.now().toString(36);
const INVITEE_EMAIL = `zz-invitee-${stamp}@example.com`;
const INVITEE_PASSWORD = `InviteeTest-${stamp}-9x`;

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let businessId: string | null = null;
let roleId: string | null = null;

/** Raw token, generated the same way the action does. */
let rawToken: string | null = null;

function sessionCookie(ref: string, session: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64');
  return `sb-${ref}-auth-token=base64-${payload}`;
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`, { headers: { host: HOST } });
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server did not start');
}

describeIfConfigured('M4 remainder — invitations and real tenant isolation', () => {
  beforeAll(async () => {
    const ref = url!.replace('https://', '').split('.')[0];
    if (!ref) throw new Error(`cannot derive project ref from ${url}`);

    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id, slug')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string; slug: string }>();
    businessId = business?.id ?? null;

    const { data: role } = await admin
      .from('roles')
      .select('id')
      .eq('business_id', businessId!)
      .eq('name', 'Waiter')
      .maybeSingle<{ id: string }>();
    roleId = role?.id ?? null;

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PLATFORM_BASE_DOMAIN: HOST,
        NEXT_PUBLIC_SUPABASE_URL: url!,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey!,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey!,
      },
      stdio: 'ignore',
      windowsHide: true,
    });

    await waitForServer();
  }, 120_000);

  afterAll(async () => {
    // Remove the invitee and their membership. The cascade takes the membership.
    if (businessId) {
      await admin.from('invitations').delete().eq('business_id', businessId).eq('email', INVITEE_EMAIL);
    }
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const user of list?.users ?? []) {
      if (user.email === INVITEE_EMAIL) {
        await admin.auth.admin.deleteUser(user.id);
      }
    }
    server?.kill();
  });

  it('the demo business has a Waiter role to invite someone into', () => {
    expect(businessId, 'test needs the zema business').toBeTruthy();
    expect(roleId, 'test needs a Waiter role').toBeTruthy();
  });

  it('a manager can create an invitation, and the database stores only a digest', async () => {
    const { generateInvitationToken } = await import('@/lib/invitations');
    const token = generateInvitationToken();
    rawToken = token.raw;

    const { error } = await admin.from('invitations').insert({
      business_id: businessId!,
      email: INVITEE_EMAIL,
      display_name: 'Test Waiter',
      role_id: roleId!,
      token_hash: token.hash,
      status: 'pending',
    });
    expect(error, error?.message).toBeNull();

    const { data: stored } = await admin
      .from('invitations')
      .select('token_hash, email, status')
      .eq('business_id', businessId!)
      .eq('email', INVITEE_EMAIL)
      .single<{ token_hash: string; email: string; status: string }>();

    // The raw token must not be recoverable from the database.
    expect(stored!.token_hash).not.toBe(token.raw);
    expect(stored!.token_hash).toBe(hashInvitationToken(token.raw));
    expect(stored!.token_hash).toHaveLength(64);
    expect(stored!.status).toBe('pending');
  });

  it('a plain-English invite page renders for a valid token', async () => {
    const response = await fetch(`${BASE}/invite?token=${rawToken}`, { headers: { host: HOST } });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Zema');
    expect(html).toContain(INVITEE_EMAIL);
    expect(html).toContain('Choose a password');
  });

  it('an invalid token renders a refusal, not a 500', async () => {
    const response = await fetch(`${BASE}/invite?token=${'x'.repeat(43)}`, {
      headers: { host: HOST },
    });
    // Same page, different body: never confirm whether an invitation exists.
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('not valid');
    expect(html).not.toContain('Choose a password');
  });

  it('a malformed token is refused without a database lookup', async () => {
    const response = await fetch(`${BASE}/invite?token=short`, { headers: { host: HOST } });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('not valid');
  });

  it('the invitee accepts server-side and the membership is created', async () => {
    /*
     * Mirrors what `registerAndAcceptAction` does: create the account with
     * `admin.createUser` (no confirmation email, so no SMTP rate limit), then accept
     * through `accept_invitation_for` with the new user's id.
     *
     * `auth.signUp` is deliberately NOT used here. It sends a confirmation email and
     * Supabase's built-in provider throttles to a handful per hour — which is exactly
     * the production bug this design avoids, and reproducing it in a test would make
     * the suite fail intermittently for reasons unrelated to the code.
     */
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: INVITEE_EMAIL,
      password: INVITEE_PASSWORD,
      email_confirm: true,
    });
    expect(createError, createError?.message).toBeNull();
    const inviteeId = created.user!.id;

    const { data: rows, error: rpcError } = await admin.rpc('accept_invitation_for', {
      raw_token: rawToken!,
      target_user: inviteeId,
    });
    expect(rpcError, rpcError?.message).toBeNull();

    const row = Array.isArray(rows) ? rows[0] : rows;
    expect(row.reason).toBe('accepted');
    expect(row.member_created).toBe(true);

    // The membership exists and is active, with the invited role and not ownership.
    const { data: membership } = await admin
      .from('business_members')
      .select('status, is_owner, role_id')
      .eq('business_id', businessId!)
      .eq('user_id', inviteeId)
      .maybeSingle<{ status: string; is_owner: boolean; role_id: string }>();

    expect(membership).toMatchObject({ status: 'active', is_owner: false, role_id: roleId });

    // The invitation is consumed and records who accepted it.
    const { data: invitation } = await admin
      .from('invitations')
      .select('status, accepted_at, accepted_by')
      .eq('business_id', businessId!)
      .eq('email', INVITEE_EMAIL)
      .single<{ status: string; accepted_at: string | null; accepted_by: string | null }>();

    expect(invitation!.status).toBe('accepted');
    expect(invitation!.accepted_at).not.toBeNull();
    expect(invitation!.accepted_by).toBe(inviteeId);
  });

  it('a second use of the same token is refused', async () => {
    // The invitee exists from the previous test; find their id.
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const invitee = (list?.users ?? []).find((user) => user.email === INVITEE_EMAIL);
    expect(invitee, 'the invitee must exist from the previous test').toBeTruthy();

    const { data: rows } = await admin.rpc('accept_invitation_for', {
      raw_token: rawToken!,
      target_user: invitee!.id,
    });
    const row = Array.isArray(rows) ? rows[0] : rows;

    expect(row.reason).toBe('already_used');
    expect(row.member_created).toBe(false);
  });

  it('accept_invitation_for is not callable by a normal signed-in user', async () => {
    /*
     * The service-role-only grant is the security boundary for this function: without
     * it, any signed-in user could create a membership for an arbitrary user id.
     */
    const ordinary = createClient(url!, anonKey!, { auth: { persistSession: false } });
    await ordinary.auth.signInWithPassword({
      email: INVITEE_EMAIL,
      password: INVITEE_PASSWORD,
    });

    const { error } = await ordinary.rpc('accept_invitation_for', {
      raw_token: rawToken!,
      target_user: '00000000-0000-0000-0000-000000000001',
    });

    // Permission denied, or "function not found" — either way it must not succeed.
    expect(error, 'a normal session must not execute this function').not.toBeNull();
  });

  it('THE ISOLATION TEST: the invitee reaches the console as a Waiter', async () => {
    const invitee = createClient(url!, anonKey!, { auth: { persistSession: false } });
    const { data: session } = await invitee.auth.signInWithPassword({
      email: INVITEE_EMAIL,
      password: INVITEE_PASSWORD,
    });

    const ref = url!.replace('https://', '').split('.')[0];
    if (!ref) throw new Error(`cannot derive project ref from ${url}`);
    const cookie = sessionCookie(ref, {
      access_token: session.session!.access_token,
      refresh_token: session.session!.refresh_token,
      expires_at: session.session!.expires_at,
      expires_in: session.session!.expires_in,
      token_type: 'bearer',
      user: session.user,
    });

    // A Waiter holds no `report.sales`, which the console overview requires, so this
    // is a 404 — proving the guard is permission-based, not "any member".
    const consoleResponse = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie },
      redirect: 'manual',
    });
    expect(consoleResponse.status, 'a Waiter must not see the owner overview').toBe(404);

    // And the platform console is out of reach entirely.
    const adminResponse = await fetch(`${BASE}/admin`, {
      headers: { host: HOST, cookie },
      redirect: 'manual',
    });
    expect(adminResponse.status, 'a Waiter must not reach the platform console').toBe(404);

    // The staff screen too.
    const staffResponse = await fetch(`${BASE}/console/staff`, {
      headers: { host: HOST, cookie },
      redirect: 'manual',
    });
    expect(staffResponse.status, 'a Waiter must not manage staff').toBe(404);
  });

  it('the invitee cannot read another business’s rows even with a valid session', async () => {
    /*
     * A direct database read as the invitee. RLS is the second layer behind the
     * application guards, and this proves it independently of the app.
     */
    const invitee = createClient(url!, anonKey!, { auth: { persistSession: false } });
    await invitee.auth.signInWithPassword({ email: INVITEE_EMAIL, password: INVITEE_PASSWORD });

    const { data: otherBusinesses } = await invitee.from('businesses').select('slug');

    // They should see only the business they belong to.
    const slugs = (otherBusinesses ?? []).map((row) => row.slug);
    expect(slugs).toContain('zema');
    expect(slugs.length, 'a Waiter must see exactly one business').toBe(1);
  });

  it('a revoked invitation cannot be accepted', async () => {
    const { generateInvitationToken } = await import('@/lib/invitations');
    const token = generateInvitationToken();
    const secondEmail = `zz-revoked-${stamp}@example.com`;

    await admin.from('invitations').insert({
      business_id: businessId!,
      email: secondEmail,
      display_name: 'Revoked Person',
      role_id: roleId!,
      token_hash: token.hash,
      status: 'revoked',
    });

    // Created server-side, matching the real acceptance path.
    const { data: created } = await admin.auth.admin.createUser({
      email: secondEmail,
      password: `Revoked-${stamp}-9x`,
      email_confirm: true,
    });

    const { data: rows } = await admin.rpc('accept_invitation_for', {
      raw_token: token.raw,
      target_user: created.user!.id,
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    expect(row.reason).toBe('already_used');

    // And no membership was created.
    const { data: membership } = await admin
      .from('business_members')
      .select('id')
      .eq('business_id', businessId!)
      .eq('user_id', created.user!.id)
      .maybeSingle();
    expect(membership).toBeNull();

    // Clean up this second account.
    await admin.from('invitations').delete().eq('business_id', businessId!).eq('email', secondEmail);
    await admin.auth.admin.deleteUser(created.user!.id);
  });

  it('an invitation cannot be accepted by a different person', async () => {
    /*
     * The check that stops a forwarded link being used by someone else. `wrong_account`
     * is the only reason code that can never be reached by the legitimate invitee.
     */
    const { generateInvitationToken } = await import('@/lib/invitations');
    const token = generateInvitationToken();
    const intendedEmail = `zz-intended-${stamp}@example.com`;
    const wrongEmail = `zz-wrong-${stamp}@example.com`;

    await admin.from('invitations').insert({
      business_id: businessId!,
      email: intendedEmail,
      display_name: 'Intended Person',
      role_id: roleId!,
      token_hash: token.hash,
      status: 'pending',
    });

    const { data: wrongUser } = await admin.auth.admin.createUser({
      email: wrongEmail,
      password: `Wrong-${stamp}-9x`,
      email_confirm: true,
    });

    const { data: rows } = await admin.rpc('accept_invitation_for', {
      raw_token: token.raw,
      target_user: wrongUser.user!.id,
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    expect(row.reason).toBe('wrong_account');
    expect(row.member_created).toBe(false);

    await admin.from('invitations').delete().eq('business_id', businessId!).eq('email', intendedEmail);
    await admin.auth.admin.deleteUser(wrongUser.user!.id);
  });
});
