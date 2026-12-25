/**
 * Staff invitation actions (FR-043).
 *
 * ## The critical distinction
 *
 * Creating an invitation does **not** create an account. It writes a row with a
 * hashed token and sends a link. The `auth.users` record appears only when the
 * invitee accepts and chooses a password.
 *
 * This matters for three reasons, and each is a bug avoided:
 *
 *   - Nobody is signed up to a business without agreeing to it.
 *   - If the email fails to send, there is no orphan account nobody can use.
 *   - A pending invitation can be revoked, because it is a row and not a user.
 *
 * ## Why `auth.admin.createUser` is not used here
 *
 * It is used elsewhere (provisioning an owner) because that is a different situation:
 * VHM is creating a business and naming its owner, and there is no invitation to
 * accept. For staff, the business is inviting a person who may be a stranger.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { getServiceClient } from '@/lib/supabase';
import { allows } from '@/lib/policy';
import { overridesFromSelection } from '@/lib/member-permissions';
import {
  buildInvitationUrl,
  detectDuplicate,
  expiresAt,
  generateInvitationToken,
  validateInvitation,
  validateInvitee,
  DUPLICATE_MESSAGE,
  INVITATION_TTL_DAYS,
} from '@/lib/invitations';
import { notifyInvitation } from '@/lib/email-notify';
import { DELETE_CONFIRM_WORD, isDeleteConfirmed } from '@/lib/destructive';
import {
  checkRoleSave,
  permissionsActorCannotAssign,
  permissionsActorCannotGrant,
  roleChangeEffect,
  validateRoleName,
  wantsNewRole,
} from '@/lib/roles';
import {
  createRoleWithPermissions,
  loadAllRoles,
} from '@/lib/roles-server';
import { filterValidPermissions, type Permission } from '@/lib/permissions';

export interface StaffActionState {
  readonly status: 'idle' | 'invited' | 'revoked' | 'ok' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
  /**
   * The invitation link, shown once on screen.
   *
   * The link is emailed too, but it is still shown here: mail can be delayed or
   * filtered, and the manager may want to hand it over directly. It is deliberately
   * returned to the caller and never stored, logged or listed later.
   */
  readonly invitationLink: string | null;
  /**
   * Whether the invitation email actually left the building.
   *
   * Null means no send was attempted (validation failed, revoked, error). True means
   * the SMTP server accepted it. False means the invite exists but the manager must
   * pass the link on themselves - the screen says so rather than claiming it was sent.
   */
  readonly emailSent?: boolean | null;
}

async function guard(): Promise<
  | {
      ok: true;
      businessId: string;
      userId: string;
      slug: string;
      businessName: string;
      /** For the assignment-escalation check: may only hand out what it holds. */
      permissions: ReadonlySet<Permission>;
      isOwner: boolean;
      canManageRoles: boolean;
    }
  | { ok: false; state: StaffActionState }
> {
  const context = await getConsoleContext();
  if (!context) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Not signed in to a business.',
        fieldErrors: {},
        invitationLink: null,
      },
    };
  }

  if (!allows(context.actor, 'staff.manage')) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Your role does not include permission to manage staff.',
        fieldErrors: {},
        invitationLink: null,
      },
    };
  }

  return {
    ok: true,
    businessId: context.business.id,
    userId: context.actor.userId,
    slug: context.business.slug,
    businessName: context.business.name,
    permissions: context.actor.permissions,
    isOwner: context.actor.isOwner,
    canManageRoles: allows(context.actor, 'role.manage'),
  };
}

export async function inviteStaffAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const roleChoice = String(formData.get('roleId') ?? '');
  const creatingRole = wantsNewRole(roleChoice);

  /*
   * Two shapes from the same form (client decision 2026-12-25):
   *
   *   - An existing role: `roleId` is a uuid, validated with the invitation rules.
   *   - A brand-new role typed on the spot ("Bartender"): the name is validated, and
   *     the rest of the person's details with the same `validateInvitee` rules.
   *
   * Creating the role needs `role.manage` too — inviting with a role you may not
   * design would otherwise be a back door around the role screen's guard.
   */
  if (creatingRole && !guardResult.canManageRoles) {
    return {
      status: 'error',
      message: 'Your role lets you invite people but not create roles. Ask the owner, or choose an existing role.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  let email: string;
  let displayName: string;
  let roleId: string | null = null;
  let newRoleName: string | null = null;

  if (creatingRole) {
    const invitee = validateInvitee({
      email: String(formData.get('email') ?? ''),
      displayName: String(formData.get('displayName') ?? ''),
    });
    const nameCheck = validateRoleName(String(formData.get('newRoleName') ?? ''));

    if (!invitee.valid || !nameCheck.valid) {
      const fieldErrors: Record<string, string> = { ...invitee.errors };
      if (!nameCheck.valid && nameCheck.error !== undefined) {
        fieldErrors['newRoleName'] = nameCheck.error;
      }
      return {
        status: 'error',
        message: 'Nothing was sent. Fix the highlighted fields.',
        fieldErrors,
        invitationLink: null,
      };
    }

    email = invitee.email;
    displayName = String(formData.get('displayName') ?? '').trim();
    newRoleName = nameCheck.name;
  } else {
    const validation = validateInvitation({
      email: String(formData.get('email') ?? ''),
      displayName: String(formData.get('displayName') ?? ''),
      roleId: roleChoice,
    });

    if (!validation.valid) {
      return {
        status: 'error',
        message: 'Nothing was sent. Fix the highlighted fields.',
        fieldErrors: validation.errors,
        invitationLink: null,
      };
    }

    email = validation.email;
    displayName = String(formData.get('displayName') ?? '').trim();
  }

  const supabase = getServiceClient();

  /*
   * Duplicate check before anything is written, including before a new role is
   * created — a duplicate must not leave an orphan role behind.
   *
   * The database has a partial unique index on pending invitations, so a duplicate
   * would also be rejected there — but as a constraint violation with no useful
   * message. Checking here produces a sentence a manager can act on.
   */
  const [{ data: memberRows }, { data: pendingRows }] = await Promise.all([
    supabase
      .from('business_members')
      .select('status, user_id')
      .eq('business_id', guardResult.businessId),
    supabase
      .from('invitations')
      .select('email')
      .eq('business_id', guardResult.businessId)
      .eq('status', 'pending'),
  ]);

  // Member emails need an auth lookup; the profile table stores them in auth.users,
  // which the service client can read.
  const memberUserIds = (memberRows ?? []).map((row) => row.user_id as string);
  const memberEmails: { email: string; status: string }[] = [];
  if (memberUserIds.length > 0) {
    const { data: userList } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const user of userList?.users ?? []) {
      if (user.email && memberUserIds.includes(user.id)) {
        const row = (memberRows ?? []).find((candidate) => candidate.user_id === user.id);
        memberEmails.push({ email: user.email, status: String(row?.status ?? 'active') });
      }
    }
  }

  const duplicate = detectDuplicate(
    email,
    memberEmails,
    (pendingRows ?? []).map((row) => ({ email: row.email as string })),
  );

  if (duplicate !== 'none') {
    return {
      status: 'error',
      message: DUPLICATE_MESSAGE[duplicate],
      fieldErrors: { email: DUPLICATE_MESSAGE[duplicate] },
      invitationLink: null,
    };
  }

  let role: { id: string; name: string };
  let createdRoleId: string | null = null;

  if (creatingRole) {
    /*
     * Creating the role "like an existing one, but…": the form picks a template
     * (`templateRoleId`) whose permissions seed the new role. The same save rules
     * as the roles screen apply: valid permissions, no escalation, and the name must
     * be free.
     */
    newRoleName = newRoleName as string;
    const templateRoleId = String(formData.get('templateRoleId') ?? '');

    const { data: existingName } = await supabase
      .from('roles')
      .select('id')
      .eq('business_id', guardResult.businessId)
      .ilike('name', newRoleName)
      .maybeSingle<{ id: string }>();

    if (existingName) {
      return {
        status: 'error',
        message: `A role called “${newRoleName}” already exists — pick it from the list instead.`,
        fieldErrors: { newRoleName: 'That name is already used in this business.' },
        invitationLink: null,
      };
    }

    let seedPermissions: Permission[] = [];
    if (/^[0-9a-f-]{36}$/i.test(templateRoleId)) {
      const { data: template } = await supabase
        .from('roles')
        .select('role_permissions ( permission )')
        .eq('id', templateRoleId)
        .eq('business_id', guardResult.businessId)
        .maybeSingle<{ role_permissions: { permission: string }[] }>();

      if (!template) {
        return {
          status: 'error',
          message: 'That starting role does not exist in this business.',
          fieldErrors: { templateRoleId: 'Choose a starting role.' },
          invitationLink: null,
        };
      }
      seedPermissions = filterValidPermissions(
        (template.role_permissions ?? []).map((p) => p.permission),
      );
    }

    const allRoles = await loadAllRoles(guardResult.businessId);
    const saveCheck = checkRoleSave(
      { roleId: null, allRoles, proposed: seedPermissions },
      { permissions: guardResult.permissions, isOwner: guardResult.isOwner },
    );

    if (!saveCheck.ok) {
      if (saveCheck.reason === 'cannot_grant') {
        return {
          status: 'error',
          message: `You cannot create a role with a permission you do not hold yourself: ${saveCheck.permissions.join(', ')}.`,
          fieldErrors: { templateRoleId: 'Choose a starting role you can assign.' },
          invitationLink: null,
        };
      }
      return { status: 'error', message: saveCheck.message, fieldErrors: {}, invitationLink: null };
    }

    const created = await createRoleWithPermissions({
      businessId: guardResult.businessId,
      name: newRoleName,
      permissions: seedPermissions,
    });

    if (!created.ok) {
      return { status: 'error', message: created.message, fieldErrors: {}, invitationLink: null };
    }

    createdRoleId = created.id;
    role = { id: created.id, name: newRoleName };
  } else {
    // The role must belong to this business. A role id from another tenant would
    // otherwise be accepted and grant permissions in the wrong business.
    const { data: existingRole } = await supabase
      .from('roles')
      .select('id, name, role_permissions ( permission )')
      .eq('id', roleChoice)
      .eq('business_id', guardResult.businessId)
      .maybeSingle<{
        id: string;
        name: string;
        role_permissions: { permission: string }[];
      }>();

    if (!existingRole) {
      return {
        status: 'error',
        message: 'That role does not exist in this business.',
        fieldErrors: { roleId: 'Choose a role.' },
        invitationLink: null,
      };
    }

    /*
     * You may only invite somebody into a role whose permissions you already hold.
     * Without this a manager with `staff.manage` could invite a "Manager" and
     * mint escalation — the same lock `checkRoleSave` puts on designing roles.
     */
    const ungrantable = permissionsActorCannotAssign(
      guardResult.permissions,
      guardResult.isOwner,
      (existingRole.role_permissions ?? []).map((p) => p.permission),
    );

    if (ungrantable.length > 0) {
      return {
        status: 'error',
        message: `You cannot assign a role that holds permissions you do not have: ${ungrantable.join(', ')}. Ask the owner to send this invitation.`,
        fieldErrors: { roleId: 'You can only assign roles whose permissions you hold.' },
        invitationLink: null,
      };
    }

    role = { id: existingRole.id, name: existingRole.name };
  }

  const token = generateInvitationToken();

  const { error } = await supabase.from('invitations').insert({
    business_id: guardResult.businessId,
    email,
    display_name: displayName,
    role_id: role.id,
    // Only the digest is stored. The raw token exists in the link below and nowhere
    // else — not in the database, not in any log.
    token_hash: token.hash,
    status: 'pending',
    invited_by: guardResult.userId,
    expires_at: expiresAt(),
  });

  if (error) {
    console.error('[staff] invitation insert failed', { code: error.code });
    // Do not leave behind a role that was created only for this invitation.
    if (createdRoleId !== null) {
      await supabase.from('roles').delete().eq('id', createdRoleId);
    }
    return {
      status: 'error',
      message: 'Could not create the invitation. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  revalidatePath('/console/staff');
  if (createdRoleId !== null) revalidatePath('/console/roles');

  const inviteLink = buildInvitationUrl(token.raw);

  /*
   * Email the invitation. Best effort, and reported honestly: if SMTP is not
   * configured or the provider rejects us, the invitation still exists and the
   * manager can copy the link. The message the manager sees must not claim an email
   * was sent when it was not.
   */
  const inviterName = guardResult.businessName;
  const sent = await notifyInvitation({
    to: email,
    businessName: guardResult.businessName,
    roleName: role.name,
    inviterName,
    inviteLink,
    expiresInDays: INVITATION_TTL_DAYS,
    asOwner: false,
  });

  const roleNote = createdRoleId !== null ? ` (new role “${role.name}” created)` : '';

  return {
    status: 'invited',
    message: sent.sent
      ? `Invitation sent to ${email} as ${role.name}${roleNote}.`
      : `Invitation created for ${email} as ${role.name}${roleNote}, but the email could not be sent - copy the link below.`,
    fieldErrors: {},
    invitationLink: inviteLink,
    emailSent: sent.sent,
  };
}

export async function revokeInvitationAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const invitationId = String(formData.get('invitationId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(invitationId)) {
    return {
      status: 'error',
      message: 'Unknown invitation.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const supabase = getServiceClient();

  // Scoped to this business: an id from another tenant matches nothing, so a forged
  // form post cannot revoke a competitor's invitation.
  const { data: invitation } = await supabase
    .from('invitations')
    .select('id, status')
    .eq('id', invitationId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; status: string }>();

  if (!invitation) {
    return {
      status: 'error',
      message: 'That invitation does not exist.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  // Revoking an accepted invitation would not remove the membership, and pretending
  // otherwise would mislead the manager. Say so instead.
  if (invitation.status !== 'pending') {
    return {
      status: 'error',
      message: `That invitation is already ${invitation.status} and cannot be revoked.`,
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const { error } = await supabase
    .from('invitations')
    .update({ status: 'revoked' })
    .eq('id', invitation.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[staff] revoke failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not revoke the invitation. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  revalidatePath('/console/staff');
  return {
    status: 'revoked',
    message: 'Invitation revoked. The link no longer works.',
    fieldErrors: {},
    invitationLink: null,
  };
}

/**
 * Delete an invitation row (client request 2026-12-25).
 *
 * Revoking keeps the row on the list so the history is visible - but a mistyped
 * address (`...@gmail.con`) is not history worth keeping, and it was left sitting in
 * the list with no way to remove it. This removes the row itself.
 *
 * ## What deletion is NOT
 *
 * Deleting an invitation does not remove a member. An accepted invitation has already
 * produced a membership row (and an `auth.users` account); the invitation is the record
 * of how they joined. Deleting *that* row would falsify the history, so an accepted
 * invitation is refused here - disable or remove the member instead.
 *
 * ## The second confirmation
 *
 * The UI asks the person to type the confirm word before the button submits, and this
 * action checks it again: a server action is a public endpoint, and the client-side
 * dialog is presentation, not authority.
 */
export async function deleteInvitationAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const invitationId = String(formData.get('invitationId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(invitationId)) {
    return {
      status: 'error',
      message: 'Unknown invitation.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  if (!isDeleteConfirmed(String(formData.get('confirmDelete') ?? ''))) {
    return {
      status: 'error',
      message: `Type ${DELETE_CONFIRM_WORD} to confirm deleting the invitation.`,
      fieldErrors: { confirmDelete: `Type ${DELETE_CONFIRM_WORD} to confirm.` },
      invitationLink: null,
    };
  }

  const supabase = getServiceClient();

  // Scoped to this business: an id from another tenant matches nothing.
  const { data: invitation } = await supabase
    .from('invitations')
    .select('id, email, status')
    .eq('id', invitationId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; email: string; status: string }>();

  if (!invitation) {
    return {
      status: 'error',
      message: 'That invitation does not exist.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  /*
   * An accepted invitation is the provenance of a real membership. Removing it would
   * lose who was invited, by whom, and when - and would not remove the account. Refuse
   * with an explanation that points at the right control.
   */
  if (invitation.status === 'accepted') {
    return {
      status: 'error',
      message:
        'That invitation was accepted, so it is kept as the record of how that person joined. Disable or remove the member instead.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const { error } = await supabase
    .from('invitations')
    .delete()
    .eq('id', invitation.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[staff] invitation delete failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not delete the invitation. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  revalidatePath('/console/staff');
  return {
    status: 'ok',
    message: `Invitation for ${invitation.email} deleted.`,
    fieldErrors: {},
    invitationLink: null,
  };
}

export async function setMemberStatusAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const memberId = String(formData.get('memberId') ?? '');
  const nextStatus = String(formData.get('status') ?? '');

  if (!/^[0-9a-f-]{36}$/i.test(memberId)) {
    return { status: 'error', message: 'Unknown member.', fieldErrors: {}, invitationLink: null };
  }
  if (nextStatus !== 'active' && nextStatus !== 'disabled') {
    return { status: 'error', message: 'Unknown status.', fieldErrors: {}, invitationLink: null };
  }

  const supabase = getServiceClient();

  const { data: member } = await supabase
    .from('business_members')
    .select('id, is_owner, user_id')
    .eq('id', memberId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; is_owner: boolean; user_id: string }>();

  if (!member) {
    return {
      status: 'error',
      message: 'That member does not exist.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  /*
   * An owner cannot be disabled here.
   *
   * Disabling the last owner would leave the business unadministrable — the same class
   * of failure as a role set with no `business.manage`. Transferring ownership is a
   * separate, deliberate act that does not exist yet.
   */
  if (member.is_owner && nextStatus === 'disabled') {
    return {
      status: 'error',
      message:
        'The business owner cannot be disabled. Transfer ownership first — this is not built yet.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  // Nor can anyone disable themselves: an owner who removes their own access has no
  // way back in, and a manager who does it cannot undo it.
  if (member.user_id === guardResult.userId && nextStatus === 'disabled') {
    return {
      status: 'error',
      message: 'You cannot disable your own account.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const { error } = await supabase
    .from('business_members')
    .update({ status: nextStatus })
    .eq('id', member.id)
    .eq('business_id', guardResult.businessId);

  if (error) {
    console.error('[staff] member status failed', { code: error.code });
    return {
      status: 'error',
      message: 'Could not update that member. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  revalidatePath('/console/staff');
  return {
    status: 'idle',
    message: nextStatus === 'disabled' ? 'Member disabled.' : 'Member re-enabled.',
    fieldErrors: {},
    invitationLink: null,
  };
}

/**
 * Move an existing member onto a different role (client decision 2026-12-25).
 *
 * Previously the role was fixed at invitation time. An owner who renamed a preset to
 * "Bartender" for one waiter had no way to put a later joiner on that role without
 * re-inviting — and could not move anyone off a role before deleting it, despite the
 * delete message telling them to "move them to another role first". This closes both.
 *
 * ## Rules, in order
 *
 *   1. `staff.manage` (the guard) and the member must be in this business.
 *   2. The target role must be in this business (a forged id from another tenant
 *      matches nothing).
 *   3. The owner's role cannot be changed here (ownership is separate from role; the
 *      owner holds everything regardless — changing the row would only confuse).
 *   4. Escalation: the actor may only assign a role whose permissions they hold.
 *   5. A role change clears the member's per-person overrides, because overrides are
 *      stored as a difference against the old base and would silently mean something
 *      else on the new one (see `roleChangeEffect`).
 */
export async function setMemberRoleAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const memberId = String(formData.get('memberId') ?? '');
  const roleId = String(formData.get('roleId') ?? '');

  if (!/^[0-9a-f-]{36}$/i.test(memberId)) {
    return { status: 'error', message: 'Unknown member.', fieldErrors: {}, invitationLink: null };
  }
  if (!/^[0-9a-f-]{36}$/i.test(roleId)) {
    return {
      status: 'error',
      message: 'Choose a role.',
      fieldErrors: { roleId: 'Choose a role.' },
      invitationLink: null,
    };
  }

  const supabase = getServiceClient();

  const { data: member } = await supabase
    .from('business_members')
    .select('id, user_id, is_owner, role_id')
    .eq('id', memberId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; user_id: string; is_owner: boolean; role_id: string }>();

  if (!member) {
    return { status: 'error', message: 'That member does not exist.', fieldErrors: {}, invitationLink: null };
  }

  if (member.is_owner) {
    return {
      status: 'error',
      message: 'The owner already holds every permission, so their role is not changed here.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  // Changing your own role is how a manager would demote themselves out of the console
  // — or, worse, promote themselves. Roles of others only.
  if (member.user_id === guardResult.userId) {
    return {
      status: 'error',
      message: 'You cannot change your own role. Ask the owner.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const { data: role } = await supabase
    .from('roles')
    .select('id, name, role_permissions ( permission )')
    .eq('id', roleId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; name: string; role_permissions: { permission: string }[] }>();

  if (!role) {
    return {
      status: 'error',
      message: 'That role does not exist in this business.',
      fieldErrors: { roleId: 'Choose a role.' },
      invitationLink: null,
    };
  }

  const ungrantable = permissionsActorCannotAssign(
    guardResult.permissions,
    guardResult.isOwner,
    (role.role_permissions ?? []).map((p) => p.permission),
  );
  if (ungrantable.length > 0) {
    return {
      status: 'error',
      message: `You cannot assign a role that holds permissions you do not have: ${ungrantable.join(', ')}.`,
      fieldErrors: { roleId: 'You can only assign roles whose permissions you hold.' },
      invitationLink: null,
    };
  }

  if (member.role_id === role.id) {
    return {
      status: 'idle',
      message: `Already on “${role.name}”.`,
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const { error: updateError } = await supabase
    .from('business_members')
    .update({ role_id: role.id })
    .eq('id', member.id)
    .eq('business_id', guardResult.businessId);

  if (updateError) {
    console.error('[staff] member role update failed', { code: updateError.code });
    return {
      status: 'error',
      message: 'Could not change the role. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const effect = roleChangeEffect(member.role_id, role.id);
  let clearedOverrides = false;
  if (effect.clearOverrides) {
    const { error: clearError } = await supabase
      .from('member_permission_overrides')
      .delete()
      .eq('business_id', guardResult.businessId)
      .eq('user_id', member.user_id);
    if (clearError) {
      // The role change is the authority and is already written; report the caveat.
      console.error('[staff] override clear after role change failed', { code: clearError.code });
    } else {
      clearedOverrides = true;
    }
  }

  revalidatePath('/console/staff');
  return {
    status: 'idle',
    message:
      effect.clearOverrides && !clearedOverrides
        ? `Moved to “${role.name}”. Their per-person permission changes could not be cleared — review them.`
        : `Moved to “${role.name}”. Any per-person permission changes for them were cleared.`,
    fieldErrors: {},
    invitationLink: null,
  };
}

/**
 * Replace a member's venue assignments (FR-042).
 *
 * FR-042: "A staff member has one or more venue assignments and one role. Their feed
 * and reports are limited to assigned venues unless the role grants business-wide
 * visibility."
 *
 * The set is replaced wholesale from the checkboxes submitted: `member_venues` is a
 * pure join table, so "save these" is delete-then-insert scoped to the member. Venue ids
 * are verified to belong to this business before any row is written — a forged id from
 * another tenant would otherwise grant scope over a competitor's venue.
 */
export async function setMemberVenuesAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const memberId = String(formData.get('memberId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) {
    return { status: 'error', message: 'Unknown member.', fieldErrors: {}, invitationLink: null };
  }

  const supabase = getServiceClient();

  const { data: member } = await supabase
    .from('business_members')
    .select('id, user_id')
    .eq('id', memberId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{ id: string; user_id: string }>();

  if (!member) {
    return { status: 'error', message: 'That member does not exist.', fieldErrors: {}, invitationLink: null };
  }

  // Only ids that really are this business's venues are kept.
  const submitted = formData
    .getAll('venueIds')
    .map((value) => String(value))
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

  let validIds: string[] = [];
  if (submitted.length > 0) {
    const { data: venueRows } = await supabase
      .from('venues')
      .select('id')
      .eq('business_id', guardResult.businessId)
      .in('id', submitted);
    validIds = (venueRows ?? []).map((row) => row.id as string);
  }

  const { error: deleteError } = await supabase
    .from('member_venues')
    .delete()
    .eq('business_id', guardResult.businessId)
    .eq('user_id', member.user_id);

  if (deleteError) {
    console.error('[staff] venue assignments clear failed', { code: deleteError.code });
    return {
      status: 'error',
      message: 'Could not save the venue assignments. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  if (validIds.length > 0) {
    const { error: insertError } = await supabase.from('member_venues').insert(
      validIds.map((venueId) => ({
        business_id: guardResult.businessId,
        user_id: member.user_id,
        venue_id: venueId,
      })),
    );
    if (insertError) {
      console.error('[staff] venue assignments insert failed', { code: insertError.code });
      return {
        status: 'error',
        message: 'Could not save the venue assignments. Please try again.',
        fieldErrors: {},
        invitationLink: null,
      };
    }
  }

  revalidatePath('/console/staff');
  return {
    status: 'idle',
    message: validIds.length === 0 ? 'No venue assignments set.' : `Assigned to ${validIds.length} venue(s).`,
    fieldErrors: {},
    invitationLink: null,
  };
}

/**
 * Save a staff member's per-person permission overrides (client decision 2026-12-24).
 *
 * The role is the base. This stores only the DIFFERENCE between the role's permissions
 * and the set the owner ticked for this one person:
 *
 *   - wanted but not in the role  -> granted = true  (add for this person)
 *   - in the role but not wanted  -> granted = false (remove for this person)
 *   - otherwise                   -> no row (the role decides)
 *
 * The owner may change these at any time. An owner's own permissions are never
 * overridden - the business must always keep its root authority.
 */
export async function setMemberPermissionsAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const guardResult = await guard();
  if (!guardResult.ok) return guardResult.state;

  const memberId = String(formData.get('memberId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) {
    return { status: 'error', message: 'Unknown member.', fieldErrors: {}, invitationLink: null };
  }

  const supabase = getServiceClient();

  const { data: member } = await supabase
    .from('business_members')
    .select('id, user_id, is_owner, roles ( role_permissions ( permission ) )')
    .eq('id', memberId)
    .eq('business_id', guardResult.businessId)
    .maybeSingle<{
      id: string;
      user_id: string;
      is_owner: boolean;
      roles: { role_permissions: { permission: string }[] } | null;
    }>();

  if (!member) {
    return { status: 'error', message: 'That member does not exist.', fieldErrors: {}, invitationLink: null };
  }

  if (member.is_owner) {
    return {
      status: 'error',
      message: 'The owner always has every permission and cannot be limited.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const rolePermissions = (member.roles?.role_permissions ?? []).map((p) => p.permission);
  const wanted = formData.getAll('permissions').map((value) => String(value));
  const overrides = overridesFromSelection(rolePermissions, wanted);

  /*
   * The same escalation lock the role editor applies (FR-041, D15). A `granted = true`
   * override hands a permission to this person; without this check a manager holding
   * only `staff.manage` could tick `payout.request` for a waiter and mint a permission
   * the owner never gave them. They may still *remove* anything, because removing
   * never escalates.
   */
  const granted = overrides.filter((row) => row.granted).map((row) => row.permission);
  const ungrantable = permissionsActorCannotGrant(
    guardResult.permissions,
    guardResult.isOwner,
    granted,
  );
  if (ungrantable.length > 0) {
    return {
      status: 'error',
      message: `You cannot add a permission you do not hold yourself: ${ungrantable.join(', ')}.`,
      fieldErrors: {},
      invitationLink: null,
    };
  }

  const { error: deleteError } = await supabase
    .from('member_permission_overrides')
    .delete()
    .eq('business_id', guardResult.businessId)
    .eq('user_id', member.user_id);

  if (deleteError) {
    console.error('[staff] permission overrides clear failed', { code: deleteError.code });
    return {
      status: 'error',
      message: 'Could not save the permissions. Please try again.',
      fieldErrors: {},
      invitationLink: null,
    };
  }

  if (overrides.length > 0) {
    const { error: insertError } = await supabase.from('member_permission_overrides').insert(
      overrides.map((row) => ({
        business_id: guardResult.businessId,
        user_id: member.user_id,
        permission: row.permission,
        granted: row.granted,
      })),
    );
    if (insertError) {
      console.error('[staff] permission overrides insert failed', { code: insertError.code });
      return {
        status: 'error',
        message: 'Could not save the permissions. Please try again.',
        fieldErrors: {},
        invitationLink: null,
      };
    }
  }

  revalidatePath('/console/staff');
  return {
    status: 'idle',
    message:
      overrides.length === 0
        ? 'Permissions now match the role exactly.'
        : `Saved ${overrides.length} permission change(s) for this person.`,
    fieldErrors: {},
    invitationLink: null,
  };
}
