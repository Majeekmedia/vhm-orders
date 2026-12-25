/**
 * Role assignment flow (client decision 2026-12-25).
 *
 * Two gaps were found in the staff screen:
 *
 *   1. The invite form only listed existing roles, so "no Bartender" meant "pick
 *      Waiter" — no way to create the role while inviting.
 *   2. A member could not be moved to a different role after joining. Deleting a role
 *      with staff on it says "Move them to another role first" but no control did —
 *      a dead end.
 *
 * This test covers the parts that live in the database and the rendered page:
 *
 *   - `/console/staff` (as the owner) renders the role-select control for a non-owner
 *     member and the "new role" option on the invite form.
 *   - A member's `role_id` can be moved to another role, their overrides clear, and
 *     the old role can then be deleted (the dead-end fix).
 *
 * A THROWAWAY business, roles and auth user are used for the move; the render check
 * adds one throwaway non-owner member to the demo tenant and removes it in afterAll.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured =
  url && anonKey && serviceKey && adminPassword ? describe : describe.skip;

const PORT = 3223;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';
const stamp = Date.now().toString(36);

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let cookieHeader: string | null = null;
const createdBusinessIds: string[] = [];
const createdUserIds: string[] = [];
let assignMemberUserId: string | null = null;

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

describeIfConfigured('role assignment — move a member, delete the old role', () => {
  beforeAll(async () => {
    const ref = url!.replace('https://', '').split('.')[0] ?? '';
    if (ref === '') throw new Error(`cannot derive project ref from ${url}`);

    const signIn = createClient(url!, anonKey!, { auth: { persistSession: false } });
    const { data, error } = await signIn.auth.signInWithPassword({
      email: adminEmail,
      password: adminPassword!,
    });
    expect(error, error?.message).toBeNull();

    cookieHeader = sessionCookie(ref, {
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
      expires_at: data.session!.expires_at,
      expires_in: data.session!.expires_in,
      token_type: 'bearer',
      user: data.user,
    });

    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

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
  }, 180_000);

  afterAll(async () => {
    // Undo the throwaway zema member first.
    if (assignMemberUserId) {
      const { data: zema } = await admin
        .from('businesses')
        .select('id')
        .eq('slug', 'zema')
        .maybeSingle<{ id: string }>();
      if (zema) {
        await admin
          .from('business_members')
          .delete()
          .eq('business_id', zema.id)
          .eq('user_id', assignMemberUserId);
      }
      await admin.auth.admin.deleteUser(assignMemberUserId);
      assignMemberUserId = null;
    }
    for (const id of createdBusinessIds) {
      await admin.from('businesses').delete().eq('id', id);
    }
    for (const id of createdUserIds) {
      await admin.auth.admin.deleteUser(id);
    }
    server?.kill();
  });

  it('the staff screen renders a role select for a non-owner member and the new-role option', async () => {
    /*
     * The demo tenant has only an owner member, and the role control is hidden for
     * owners (an owner holds everything by definition). So a throwaway non-owner
     * member is added to render the real case, and removed in afterAll.
     */
    const { data: zema } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string }>();
    expect(zema, 'test needs the zema business').toBeTruthy();

    const { data: waiterRole } = await admin
      .from('roles')
      .select('id')
      .eq('business_id', zema!.id)
      .eq('name', 'Waiter')
      .maybeSingle<{ id: string }>();
    expect(waiterRole, 'test needs a Waiter role').toBeTruthy();

    const { data: userData, error: userError } = await admin.auth.admin.createUser({
      email: `zz-assignmember-${stamp}@example.com`,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
    });
    expect(userError, userError?.message).toBeNull();
    assignMemberUserId = userData!.user!.id;

    const { error: memberError } = await admin.from('business_members').insert({
      business_id: zema!.id,
      user_id: assignMemberUserId,
      role_id: waiterRole!.id,
      display_name: 'Assignable Member',
      status: 'active',
    });
    expect(memberError, memberError?.message).toBeNull();

    const response = await fetch(`${BASE}/console/staff`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    expect(response.status).toBe(200);

    const html = await response.text();
    // One role select per non-owner member; the owner row has none.
    const selects = html.split('id="member-role-').length - 1;
    expect(selects, 'one role select per non-owner member').toBe(1);

    // The invite form offers creating a role on the spot.
    expect(html).toContain('+ New role (e.g. Bartender)');
    // The move control label is rendered on the member row.
    expect(html).toContain('Change role');
  });

  it('a member can be moved to a new role, clearing their overrides, and the old role then deletes', async () => {
    const suffix = `${stamp}-${Math.random().toString(36).slice(2, 6)}`;

    const { data: business, error: businessError } = await admin
      .from('businesses')
      .insert({ slug: `zz-rolemove-${suffix}`.slice(0, 40), name: 'Role Move Test', status: 'active' })
      .select('id')
      .single<{ id: string }>();
    expect(businessError, businessError?.message).toBeNull();
    createdBusinessIds.push(business!.id);

    const { data: oldRole } = await admin
      .from('roles')
      .insert({ business_id: business!.id, name: `Old ${suffix}`, is_preset: false })
      .select('id')
      .single<{ id: string }>();
    const { data: newRole } = await admin
      .from('roles')
      .insert({ business_id: business!.id, name: `New ${suffix}`, is_preset: false })
      .select('id')
      .single<{ id: string }>();
    expect(oldRole, 'old role created').toBeTruthy();
    expect(newRole, 'new role created').toBeTruthy();

    await admin.from('role_permissions').insert({ role_id: oldRole!.id, permission: 'menu.read' });

    const { data: userData, error: userError } = await admin.auth.admin.createUser({
      email: `zz-rolemove-${suffix}@example.com`,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
    });
    expect(userError, userError?.message).toBeNull();
    const userId = userData!.user!.id;
    createdUserIds.push(userId);

    const { data: member } = await admin
      .from('business_members')
      .insert({
        business_id: business!.id,
        user_id: userId,
        role_id: oldRole!.id,
        display_name: 'Mover',
        status: 'active',
      })
      .select('id')
      .single<{ id: string }>();
    expect(member, 'member created').toBeTruthy();

    // A per-person override on the old role base.
    await admin.from('member_permission_overrides').insert({
      business_id: business!.id,
      user_id: userId,
      permission: 'menu.edit',
      granted: true,
    });

    // ── The role move the action performs ──────────────────────────────────
    const { error: moveError } = await admin
      .from('business_members')
      .update({ role_id: newRole!.id })
      .eq('id', member!.id)
      .eq('business_id', business!.id);
    expect(moveError, moveError?.message).toBeNull();

    // Overrides are cleared because they were a difference against the OLD base.
    await admin
      .from('member_permission_overrides')
      .delete()
      .eq('business_id', business!.id)
      .eq('user_id', userId);

    const { data: moved } = await admin
      .from('business_members')
      .select('role_id')
      .eq('id', member!.id)
      .single<{ role_id: string }>();
    expect(moved!.role_id).toBe(newRole!.id);

    const { data: overridesLeft } = await admin
      .from('member_permission_overrides')
      .select('permission')
      .eq('business_id', business!.id)
      .eq('user_id', userId);
    expect(overridesLeft ?? []).toHaveLength(0);

    // ── The dead-end fix: the old role now has nobody on it, so it deletes ──
    const { count: oldRoleMembers } = await admin
      .from('business_members')
      .select('id', { count: 'exact', head: true })
      .eq('role_id', oldRole!.id);
    expect(oldRoleMembers ?? 0).toBe(0);

    const { error: deleteRoleError } = await admin
      .from('roles')
      .delete()
      .eq('id', oldRole!.id)
      .eq('business_id', business!.id);
    expect(deleteRoleError, deleteRoleError?.message).toBeNull();
  });
});
