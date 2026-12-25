/**
 * Role management actions (FR-041).
 *
 * Guard: `role.manage`. Separate from `staff.manage` so a business can let a shift
 * supervisor onboard people without letting them redesign permissions.
 *
 * Every action follows the same order, and the order matters:
 *
 *   1. **Permission** — does this actor hold `role.manage`?
 *   2. **Ownership** — does this role belong to *this* business?
 *   3. **Escalation** — is the actor granting anything it does not itself hold?
 *   4. **Business continuity** — would the result leave nobody able to manage?
 *
 * Steps 3 and 4 are delegated to `lib/roles.ts` so the create and edit paths apply
 * identical rules. Two copies of a rule is how the landing-page bug happened.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { filterValidPermissions, type Permission } from '@/lib/permissions';
import {
  checkRoleDeletable,
  checkRoleSave,
  suggestCopyName,
  validateRole,
} from '@/lib/roles';
import {
  createRoleWithPermissions,
  loadAllRoles,
  writeRolePermissions,
} from '@/lib/roles-server';

export interface RoleActionState {
  readonly status: 'idle' | 'saved' | 'deleted' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

interface Guarded {
  readonly businessId: string;
  readonly userId: string;
  readonly slug: string;
  readonly permissions: ReadonlySet<Permission>;
  readonly isOwner: boolean;
}

async function guard(): Promise<
  { ok: true; context: Guarded } | { ok: false; state: RoleActionState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return {
      ok: false,
      state: { status: 'error', message: 'Not signed in to a business.', fieldErrors: {} },
    };
  }

  if (!allows(context.actor, 'role.manage')) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to manage roles.',
        fieldErrors: {},
      },
    };
  }

  return {
    ok: true,
    context: {
      businessId: context.business.id,
      userId: context.actor.userId,
      slug: context.business.slug,
      permissions: context.actor.permissions,
      isOwner: context.actor.isOwner,
    },
  };
}


// ── Create ────────────────────────────────────────────────────────────────

export async function createRoleAction(
  _previous: RoleActionState,
  formData: FormData,
): Promise<RoleActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;
  const { context } = guardResult;

  const validation = validateRole({
    name: String(formData.get('name') ?? ''),
    permissions: formData.getAll('permissions').map(String),
  });

  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const allRoles = await loadAllRoles(context.businessId);

  const check = checkRoleSave(
    { roleId: null, allRoles, proposed: validation.permissions },
    { permissions: context.permissions, isOwner: context.isOwner },
  );

  if (!check.ok) {
    if (check.reason === 'cannot_grant') {
      return {
        status: 'error',
        message: `You cannot grant a permission you do not have yourself: ${check.permissions.join(', ')}.`,
        fieldErrors: { permissions: 'Remove the highlighted permissions.' },
      };
    }
    return { status: 'error', message: check.message, fieldErrors: {} };
  }

  const supabase = getServiceClient();

  // Name collision is a database constraint; checking first turns it into a sentence.
  const { data: existing } = await supabase
    .from('roles')
    .select('id')
    .eq('business_id', context.businessId)
    .ilike('name', validation.name)
    .maybeSingle<{ id: string }>();

  if (existing) {
    return {
      status: 'error',
      message: 'That role name is already used in this business.',
      fieldErrors: { name: 'Choose a different name.' },
    };
  }

  const created = await createRoleWithPermissions({
    businessId: context.businessId,
    name: validation.name,
    permissions: validation.permissions,
  });

  if (!created.ok) {
    return { status: 'error', message: created.message, fieldErrors: {} };
  }

  revalidatePath('/console/roles');
  revalidatePath('/console/staff');

  return {
    status: 'saved',
    message: `Created “${validation.name}” with ${validation.permissions.length} permissions.`,
    fieldErrors: {},
  };
}

// ── Update ────────────────────────────────────────────────────────────────

export async function updateRoleAction(
  _previous: RoleActionState,
  formData: FormData,
): Promise<RoleActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;
  const { context } = guardResult;

  const roleId = String(formData.get('roleId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(roleId)) {
    return { status: 'error', message: 'Unknown role.', fieldErrors: {} };
  }

  const validation = validateRole({
    name: String(formData.get('name') ?? ''),
    permissions: formData.getAll('permissions').map(String),
  });

  if (!validation.valid) {
    return { status: 'error', message: 'Nothing was saved.', fieldErrors: validation.errors };
  }

  const supabase = getServiceClient();

  // Ownership check: a role id from another tenant matches nothing here.
  const { data: role } = await supabase
    .from('roles')
    .select('id, name')
    .eq('id', roleId)
    .eq('business_id', context.businessId)
    .maybeSingle<{ id: string; name: string }>();

  if (!role) {
    return { status: 'error', message: 'That role does not exist.', fieldErrors: {} };
  }

  const allRoles = await loadAllRoles(context.businessId);

  const check = checkRoleSave(
    { roleId, allRoles, proposed: validation.permissions },
    { permissions: context.permissions, isOwner: context.isOwner },
  );

  if (!check.ok) {
    if (check.reason === 'cannot_grant') {
      return {
        status: 'error',
        message: `You cannot grant a permission you do not have yourself: ${check.permissions.join(', ')}.`,
        fieldErrors: { permissions: 'Remove the highlighted permissions.' },
      };
    }
    return { status: 'error', message: check.message, fieldErrors: {} };
  }

  // Renaming needs the same collision check as creating, excluding this role itself.
  if (validation.name.toLowerCase() !== role.name.toLowerCase()) {
    const { data: clash } = await supabase
      .from('roles')
      .select('id')
      .eq('business_id', context.businessId)
      .ilike('name', validation.name)
      .neq('id', roleId)
      .maybeSingle<{ id: string }>();

    if (clash) {
      return {
        status: 'error',
        message: 'Another role already uses that name.',
        fieldErrors: { name: 'Choose a different name.' },
      };
    }
  }

  const { error: renameError } = await supabase
    .from('roles')
    .update({ name: validation.name })
    .eq('id', roleId)
    .eq('business_id', context.businessId);

  if (renameError) {
    console.error('[roles] rename failed', { code: renameError.code });
    return { status: 'error', message: 'Could not save the role. Please try again.', fieldErrors: {} };
  }

  const permError = await writeRolePermissions(roleId, validation.permissions);
  if (permError) {
    console.error('[roles] permission write failed', { code: permError.code });
    return {
      status: 'error',
      message:
        'The name was saved but the permissions were not. Reload and try again — check the permissions carefully.',
      fieldErrors: {},
    };
  }

  revalidatePath('/console/roles');
  revalidatePath('/console/staff');

  return {
    status: 'saved',
    message: `Saved “${validation.name}” with ${validation.permissions.length} permissions.`,
    fieldErrors: {},
  };
}

// ── Duplicate ─────────────────────────────────────────────────────────────

export async function duplicateRoleAction(
  _previous: RoleActionState,
  formData: FormData,
): Promise<RoleActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;
  const { context } = guardResult;

  const roleId = String(formData.get('roleId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(roleId)) {
    return { status: 'error', message: 'Unknown role.', fieldErrors: {} };
  }

  const supabase = getServiceClient();
  const { data: source } = await supabase
    .from('roles')
    .select('id, name, role_permissions ( permission )')
    .eq('id', roleId)
    .eq('business_id', context.businessId)
    .maybeSingle<{ id: string; name: string; role_permissions: { permission: string }[] }>();

  if (!source) {
    return { status: 'error', message: 'That role does not exist.', fieldErrors: {} };
  }

  const { data: allNames } = await supabase
    .from('roles')
    .select('name')
    .eq('business_id', context.businessId);

  const copyName = suggestCopyName(
    source.name,
    (allNames ?? []).map((row) => row.name as string),
  );

  const permissions = filterValidPermissions(source.role_permissions.map((p) => p.permission));

  // A copy grants exactly what the source granted, so escalation cannot occur — the
  // actor could already have made this role. Continuity cannot break either: copying
  // adds a role and removes none.
  const created = await createRoleWithPermissions({
    businessId: context.businessId,
    name: copyName,
    permissions,
  });

  if (!created.ok) {
    return { status: 'error', message: created.message, fieldErrors: {} };
  }

  revalidatePath('/console/roles');
  revalidatePath('/console/staff');

  return {
    status: 'saved',
    message: `Copied to “${copyName}”. Edit it to suit.`,
    fieldErrors: {},
  };
}

// ── Delete ────────────────────────────────────────────────────────────────

export async function deleteRoleAction(
  _previous: RoleActionState,
  formData: FormData,
): Promise<RoleActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;
  const { context } = guardResult;

  const roleId = String(formData.get('roleId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(roleId)) {
    return { status: 'error', message: 'Unknown role.', fieldErrors: {} };
  }

  const supabase = getServiceClient();
  const { data: role } = await supabase
    .from('roles')
    .select('id, name, role_permissions ( permission )')
    .eq('id', roleId)
    .eq('business_id', context.businessId)
    .maybeSingle<{ id: string; name: string; role_permissions: { permission: string }[] }>();

  if (!role) {
    return { status: 'error', message: 'That role does not exist.', fieldErrors: {} };
  }

  const { count: memberCount } = await supabase
    .from('business_members')
    .select('id', { count: 'exact', head: true })
    .eq('role_id', roleId);

  const allRoles = await loadAllRoles(context.businessId);

  const deletable = checkRoleDeletable(
    {
      id: roleId,
      permissions: filterValidPermissions(role.role_permissions.map((p) => p.permission)),
    },
    allRoles,
    memberCount ?? 0,
  );

  if (!deletable.ok) {
    return { status: 'error', message: deletable.message, fieldErrors: {} };
  }

  const { error } = await supabase
    .from('roles')
    .delete()
    .eq('id', roleId)
    .eq('business_id', context.businessId);

  if (error) {
    console.error('[roles] delete failed', { code: error.code });
    return { status: 'error', message: 'Could not delete the role. Please try again.', fieldErrors: {} };
  }

  revalidatePath('/console/roles');
  revalidatePath('/console/staff');

  return { status: 'deleted', message: `Deleted “${role.name}”.`, fieldErrors: {} };
}
