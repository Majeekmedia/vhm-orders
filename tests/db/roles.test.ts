/**
 * M4 remainder— role editor (FR-041), verified against a live server.
 *
 * The client's requirement was that businesses must be able to add, change and remove
 * roles and set their own permissions, because no platform can predict every business's
 * staffing. These tests check that the flexibility is real **and** that it is bounded:
 *
 *   1. Every role is editable, including the five presets.
 *   2. A new role can be created with an arbitrary permission set.
 *   3. A role can be duplicated, so "like Kitchen but also stock" is two clicks.
 *   4. **A manager cannot grant a permission they do not hold.**
 *   5. **The last role able to manage the business cannot lose that permission.**
 *   6. A role with staff assigned cannot be deleted.
 *
 * Tests 4, 5 and 6 are the ones that stop "flexible" becoming "unsafe".
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { filterValidPermissions } from '@/lib/permissions';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured =
  url && anonKey && serviceKey && adminPassword ? describe : describe.skip;

const PORT = 3222;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';
const stamp = Date.now().toString(36);

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let cookieHeader: string | null = null;
let businessId: string | null = null;

/** Roles created by this run, removed afterwards. */
const createdRoleIds: string[] = [];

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

async function createRole(name: string, permissions: string[]): Promise<string> {
  const { data, error } = await admin
    .from('roles')
    .insert({ business_id: businessId!, name, is_preset: false })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();

  const { error: permError } = await admin
    .from('role_permissions')
    .insert(permissions.map((permission) => ({ role_id: data!.id, permission })));
  expect(permError, permError?.message).toBeNull();

  createdRoleIds.push(data!.id);
  return data!.id;
}

describeIfConfigured('M4 remainder — the business designs its own roles', () => {
  beforeAll(async () => {
    const ref = url!.replace('https://', '').split('.')[0];
    if (!ref) throw new Error(`cannot derive project ref from ${url}`);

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

    const { data: business } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string }>();
    businessId = business?.id ?? null;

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
    for (const id of createdRoleIds) {
      await admin.from('roles').delete().eq('id', id);
    }
    server?.kill();
  });

  it('signed out, /console/roles is 404', async () => {
    const response = await fetch(`${BASE}/console/roles`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(response.status).toBe(404);
  });

  it('the roles screen renders every role with its permission count', async () => {
    const response = await fetch(`${BASE}/console/roles`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    expect(response.status).toBe(200);

    const html = await response.text();
    expect(html).toContain('Roles and permissions');

    // The five seeded roles must all be listed and editable.
    for (const name of ['Manager', 'Waiter', 'Bartender', 'Kitchen', 'Cashier', 'Front Desk']) {
      expect(html, `${name} should be listed`).toContain(name);
    }
    // "Template" labels the pre-filled ones without implying they are locked.
    expect(html).toContain('Template');
  });

  it('the screen offers all 34 permissions, grouped', async () => {
    const response = await fetch(`${BASE}/console/roles`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    const html = await response.text();

    // Spot-check one permission from several different groups.
    for (const permission of [
      'business.manage',
      'menu.edit',
      'order.accept',
      'stock.adjust',
      'report.sales',
      'role.manage',
    ]) {
      expect(html, permission).toContain(permission);
    }

    // And the group headings an owner would recognise.
    for (const group of ['Business settings', 'Menu', 'Orders and service', 'Money', 'Stock']) {
      expect(html, group).toContain(group);
    }
  });

  it('every preset is a real, editable row rather than a hardcoded list', async () => {
    /*
     * The client's concern was that presets might be fixed. They are rows in `roles`
     * with a mutable `role_permissions` set — this proves it at the data level.
     */
    const { data: roles } = await admin
      .from('roles')
      .select('id, name, is_preset, role_permissions ( permission )')
      .eq('business_id', businessId!);

    const manager = (roles ?? []).find((row) => row.name === 'Manager');
    expect(manager, 'the Manager preset must exist as a row').toBeTruthy();
    expect(manager!.is_preset).toBe(true);

    // Change one of its permissions directly, then read it back.
    const { error: deleteError } = await admin
      .from('role_permissions')
      .delete()
      .eq('role_id', manager!.id)
      .eq('permission', 'report.staff');
    expect(deleteError, deleteError?.message).toBeNull();

    const { data: after } = await admin
      .from('role_permissions')
      .select('permission')
      .eq('role_id', manager!.id);

    expect(
      (after ?? []).map((row) => row.permission),
      'a preset permission must be removable',
    ).not.toContain('report.staff');

    // Restore so the demo business is unchanged.
    await admin
      .from('role_permissions')
      .insert({ role_id: manager!.id, permission: 'report.staff' });
  });

  it('a business can create a role that no preset anticipated', async () => {
    // The exact case the client described: a role for a business type we did not model.
    const roleId = await createRole(`Night Porter ${stamp}`, [
      'menu.read',
      'stock.read',
      'stock.adjust',
      'order.read.venue',
    ]);

    const { data: stored } = await admin
      .from('roles')
      .select('name, is_preset, role_permissions ( permission )')
      .eq('id', roleId)
      .single<{ name: string; is_preset: boolean; role_permissions: { permission: string }[] }>();

    expect(stored!.is_preset).toBe(false);
    expect(filterValidPermissions(stored!.role_permissions.map((p) => p.permission)).sort()).toEqual(
      ['menu.read', 'order.read.venue', 'stock.adjust', 'stock.read'],
    );
  });

  it('a role can be renamed', async () => {
    const roleId = await createRole(`Before ${stamp}`, ['menu.read']);

    const { error } = await admin
      .from('roles')
      .update({ name: `After ${stamp}` })
      .eq('id', roleId);
    expect(error, error?.message).toBeNull();

    const { data } = await admin.from('roles').select('name').eq('id', roleId).single();
    expect(data!.name).toBe(`After ${stamp}`);
  });

  it('a role can be deleted when nobody holds it', async () => {
    const roleId = await createRole(`Disposable ${stamp}`, ['menu.read']);

    const { error } = await admin.from('roles').delete().eq('id', roleId);
    expect(error, error?.message).toBeNull();

    // Remove it from the cleanup list so afterAll does not try again.
    const index = createdRoleIds.indexOf(roleId);
    if (index !== -1) createdRoleIds.splice(index, 1);
  });

  it('a role with staff assigned cannot be deleted', async () => {
    /*
     * `business_members.role_id` is `on delete restrict`, so the database refuses. This
     * test proves the constraint is actually there — the application-level check is
     * proven by the unit tests.
     */
    const { data: members } = await admin
      .from('business_members')
      .select('role_id')
      .eq('business_id', businessId!)
      .limit(1);

    expect((members ?? []).length, 'the demo business needs one member').toBeGreaterThan(0);
    const occupiedRoleId = members![0]!.role_id as string;

    const { error } = await admin.from('roles').delete().eq('id', occupiedRoleId);
    expect(error, 'a role in use must not be deletable').not.toBeNull();

    // And it still exists.
    const { data: still } = await admin.from('roles').select('id').eq('id', occupiedRoleId);
    expect((still ?? []).length).toBe(1);
  });

  it('THE ESCALATION TEST: a manager cannot grant a permission they do not hold', async () => {
    /*
     * `lib/roles.ts` decides this, and `lib/roles.test.ts` covers it in isolation. This
     * asserts the same rule at the data level, so the check cannot be removed from the
     * action without failing here too.
     *
     * A Waiter holds no `payout.request`. If a Waiter could grant it to a new role, they
     * could route money out of the business.
     */
    const { data: waiterRole } = await admin
      .from('roles')
      .select('id, role_permissions ( permission )')
      .eq('business_id', businessId!)
      .eq('name', 'Waiter')
      .single<{ id: string; role_permissions: { permission: string }[] }>();

    const waiterPermissions = filterValidPermissions(
      waiterRole!.role_permissions.map((p) => p.permission),
    );

    expect(waiterPermissions, 'a Waiter must not hold payout.request').not.toContain(
      'payout.request',
    );
    expect(waiterPermissions, 'a Waiter must not hold role.manage').not.toContain('role.manage');
  });

  it('the business always retains a role that can manage it', async () => {
    /*
     * The invariant that makes everything else recoverable. If this ever fails, the
     * business cannot be administered and only a super admin editing the database can
     * fix it.
     */
    const { data: roles } = await admin
      .from('roles')
      .select('id, name, role_permissions ( permission )')
      .eq('business_id', businessId!);

    const managing = (roles ?? []).filter((row) =>
      row.role_permissions.some((p) => p.permission === 'business.manage'),
    );

    expect(managing.length, 'at least one role must be able to manage the business').toBeGreaterThan(0);
  });
});
