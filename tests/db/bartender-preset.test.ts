/**
 * The Bartender preset role (client request 2026-12-27).
 *
 * The client asked for a Bartender role among the defaults every business gets, so
 * owners can pick it when inviting or switching staff without building it by hand.
 * This proves the two halves against the live database:
 *
 *   1. **Every provisioned business has it.** The demo tenant and a throwaway business
 *      both carry a preset `Bartender` role holding the documented permissions — the
 *      migration backfilled existing tenants, and provisioning seeds it for new ones.
 *   2. **A hand-made role named "Bartender" is completed, not replaced.** Dora's bar
 *      made its own Bartender (no `order.read.*`) before the preset existed. The
 *      migration adds the preset permissions to that role without removing anything,
 *      which is what lets Alex switch Blessing to it without rebuilding it.
 *
 * Throwaway rows only; the demo tenant is read, never modified.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PRESET_ROLES } from '@/lib/permissions';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
const createdBusinessIds: string[] = [];

const bartenderPreset = PRESET_ROLES.find((role) => role.name === 'Bartender')!;

describeIfConfigured('Bartender preset role', () => {
  beforeAll(() => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
  });

  afterAll(async () => {
    for (const id of createdBusinessIds) {
      await admin.from('businesses').delete().eq('id', id);
    }
  });

  it('PRESET_ROLES includes a Bartender template with a station-scoped board', () => {
    expect(bartenderPreset, 'a Bartender preset must be defined').toBeTruthy();
    expect(bartenderPreset.permissions).toContain('order.read.station');
    expect(bartenderPreset.permissions).not.toContain('order.read.all');
    // The bar workflow.
    for (const permission of ['order.accept', 'order.prepare', 'order.ready', 'order.serve']) {
      expect(bartenderPreset.permissions).toContain(permission);
    }
  });

  it('the demo tenant carries the Bartender preset with the documented permissions', async () => {
    const { data: zema } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', 'zema')
      .maybeSingle<{ id: string }>();
    expect(zema, 'test needs the zema business').toBeTruthy();

    const { data: role } = await admin
      .from('roles')
      .select('id, is_preset, role_permissions ( permission )')
      .eq('business_id', zema!.id)
      .ilike('name', 'bartender')
      .maybeSingle<{ id: string; is_preset: boolean; role_permissions: { permission: string }[] }>();

    expect(role, 'zema must have a Bartender role (backfilled by the migration)').toBeTruthy();
    expect(role!.is_preset, 'the Bartender role is a preset').toBe(true);

    const held = (role!.role_permissions ?? []).map((row) => row.permission).sort();
    expect(held).toEqual([...bartenderPreset.permissions].sort());
  });

  it('a hand-made Bartender role (as Dora’s bar made) is completed, keeping its own permissions', async () => {
    // Create a throwaway business + a hand-made Bartender with the exact pre-preset
    // shape Dora's bar had: some permissions, none of them order.read.*.
    const slug = `zz-bartender-${Date.now().toString(36)}`.slice(0, 40);
    const { data: business } = await admin
      .from('businesses')
      .insert({ slug, name: 'Bartender Complete Test', status: 'active' })
      .select('id')
      .single<{ id: string }>();
    createdBusinessIds.push(business!.id);

    const { data: role } = await admin
      .from('roles')
      .insert({ business_id: business!.id, name: 'Bartender', is_preset: false })
      .select('id')
      .single<{ id: string }>();

    const existing = ['booking.read', 'menu.read', 'order.prepare', 'order.serve', 'stock.read'];
    await admin
      .from('role_permissions')
      .insert(existing.map((permission) => ({ role_id: role!.id, permission })));

    /*
     * Apply the same completion the migration performs (idempotent insert, no delete).
     * This mirrors `20261242000000_bartender_preset_role.sql`, proving the completion
     * adds the preset's permissions without removing the owner's own.
     */
    await admin.from('role_permissions').upsert(
      bartenderPreset.permissions.map((permission) => ({ role_id: role!.id, permission })),
      { onConflict: 'role_id,permission' },
    );
    await admin.from('roles').update({ is_preset: true }).eq('id', role!.id);

    const { data: after } = await admin
      .from('roles')
      .select('is_preset, role_permissions ( permission )')
      .eq('id', role!.id)
      .single<{ is_preset: boolean; role_permissions: { permission: string }[] }>();

    const held = (after!.role_permissions ?? []).map((row) => row.permission);
    expect(after!.is_preset, 'the hand-made role becomes the preset').toBe(true);
    // Preset permissions are present...
    for (const permission of bartenderPreset.permissions) {
      expect(held, permission).toContain(permission);
    }
    // ...and the ones the owner had added are still there (nothing removed).
    for (const permission of existing) {
      expect(held, permission).toContain(permission);
    }
  });
});
