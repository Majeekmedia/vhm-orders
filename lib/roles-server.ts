/**
 * Server-side role writes shared by the roles screen and the staff screen.
 *
 * `lib/roles.ts` holds the *rules* (pure, so the client editor and the server action
 * agree). This file holds the *writes* — kept out of `lib/roles.ts` because that module
 * is imported by client components and must never pull in the service-role client.
 *
 * ## Why this exists at all
 *
 * The invite form can now create a role on the spot (client decision 2026-12-25), so
 * creating a role had two callers. Writing the insert + permission write + rollback in
 * both places is how the two copies drift — the exact class of bug `checkRoleSave` was
 * centralised to prevent. Both paths call the same three functions here.
 */

import { getServiceClient } from '@/lib/supabase';
import { filterValidPermissions, type Permission } from '@/lib/permissions';

/** Every role in the business with its permissions, for the continuity check. */
export async function loadAllRoles(
  businessId: string,
): Promise<{ id: string; permissions: Permission[] }[]> {
  const supabase = getServiceClient();
  const { data } = await supabase
    .from('roles')
    .select('id, role_permissions ( permission )')
    .eq('business_id', businessId)
    .returns<{ id: string; role_permissions: { permission: string }[] }[]>();

  return (data ?? []).map((row) => ({
    id: row.id,
    permissions: filterValidPermissions(row.role_permissions.map((p) => p.permission)),
  }));
}

/** Replace a role's permission set. Delete-then-insert: there is no merge semantic. */
export async function writeRolePermissions(
  roleId: string,
  permissions: readonly Permission[],
) {
  const supabase = getServiceClient();

  const { error: clearError } = await supabase
    .from('role_permissions')
    .delete()
    .eq('role_id', roleId);

  if (clearError) return clearError;

  // A role with zero permissions is refused by validation, so this is never empty.
  const { error: insertError } = await supabase
    .from('role_permissions')
    .insert(permissions.map((permission) => ({ role_id: roleId, permission })));

  return insertError;
}

/**
 * Create a role and its permissions, rolling the role back if the permission write
 * fails so a half-created role with no permissions is never left behind.
 */
export async function createRoleWithPermissions(args: {
  readonly businessId: string;
  readonly name: string;
  readonly permissions: readonly Permission[];
  readonly isPreset?: boolean;
}): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const supabase = getServiceClient();

  const { data: created, error: createError } = await supabase
    .from('roles')
    .insert({
      business_id: args.businessId,
      name: args.name,
      // Not a preset: a business's own role. The flag drives the "template" label
      // in the UI, nothing else — presets are editable like any other role.
      is_preset: args.isPreset ?? false,
    })
    .select('id')
    .single<{ id: string }>();

  if (createError || !created) {
    console.error('[roles] create failed', { code: createError?.code });
    return { ok: false, message: 'Could not create the role. Please try again.' };
  }

  const permError = await writeRolePermissions(created.id, args.permissions);
  if (permError) {
    // Roll back the role rather than leave a role with no permissions, which cannot do
    // anything and would look like a save that half-worked.
    await supabase.from('roles').delete().eq('id', created.id);
    console.error('[roles] permission write failed', { code: permError.code });
    return { ok: false, message: 'Could not save the permissions. Nothing was created.' };
  }

  return { ok: true, id: created.id };
}
