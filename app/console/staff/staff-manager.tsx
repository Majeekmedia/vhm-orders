'use client';

/**
 * Staff screen (FR-042, FR-043).
 *
 * Two lists that answer two different questions:
 *
 *   **Members**  — who can sign in right now.
 *   **Invitations** — who has been asked and has not accepted yet.
 *
 * Conflating them is the mistake this screen exists to avoid. An invited person is not
 * a member; before they accept, no account exists for them at all.
 *
 * ## The invitation link
 *
 * There is no email provider configured, so an invitation cannot send itself. Rather
 * than pretend otherwise, the link is shown **once** after creation with a copy
 * button. The manager sends it themselves — WhatsApp, SMS, however they already talk
 * to their staff.
 *
 * The link is never stored or listed later, because only its SHA-256 digest is in the
 * database. If the manager loses it, they revoke and re-invite. That is deliberate:
 * a downloadable list of working bearer credentials is a liability.
 */

import { useActionState, useState } from 'react';
import {
  deleteInvitationAction,
  inviteStaffAction,
  revokeInvitationAction,
  setMemberPermissionsAction,
  setMemberRoleAction,
  setMemberStatusAction,
  setMemberVenuesAction,
} from './actions';
import { initialStaffState } from './state';
import { DELETE_CONFIRM_WORD, isDeleteConfirmed } from '@/lib/destructive';
import { NEW_ROLE_OPTION, PERMISSION_GROUPS, wantsNewRole } from '@/lib/roles';
import { permissionDescription, permissionLabel, type Permission } from '@/lib/permissions';

export interface MemberView {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  /** The member's assigned role id — needed by the role-change control. */
  readonly roleId: string;
  readonly roleName: string;
  /** The role's base permissions (client decision 2026-12-24). */
  readonly rolePermissions: readonly string[];
  /** Per-person overrides on top of the role. */
  readonly permissionOverrides: readonly { readonly permission: string; readonly granted: boolean }[];
  readonly status: 'invited' | 'active' | 'disabled';
  readonly isOwner: boolean;
  /** FR-042: the venues this member is assigned to. Empty = no venue scope yet. */
  readonly venueIds: readonly string[];
}

export interface VenueOption {
  readonly id: string;
  readonly name: string;
}

export interface InvitationView {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly roleName: string;
  readonly status: 'pending' | 'accepted' | 'revoked' | 'expired';
  readonly expiresAt: string;
  readonly isExpired: boolean;
}

export interface RoleOption {
  readonly id: string;
  readonly name: string;
  readonly permissionCount: number;
  /** False when this actor holds a permission the role grants and so cannot assign it. */
  readonly assignable: boolean;
}

export function StaffManager({
  members,
  invitations,
  roles,
  venues,
  currentUserId,
  canManageRoles,
}: {
  members: readonly MemberView[];
  invitations: readonly InvitationView[];
  roles: readonly RoleOption[];
  venues: readonly VenueOption[];
  currentUserId: string;
  /** Whether the invite form may create a new role on the spot (`role.manage`). */
  canManageRoles: boolean;
}) {
  const pending = invitations.filter((row) => row.status === 'pending' && !row.isExpired);

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      <InviteForm roles={roles} canManageRoles={canManageRoles} />

      <section>
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>
          Members
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {members.length}
          </span>
        </h2>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          People who can sign in today. Disabling someone keeps their history and blocks
          their access.
        </p>

        <div style={{ border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
          {members.length === 0 ? (
            <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
              No members yet.
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {members.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  venues={venues}
                  roles={roles}
                  isSelf={member.userId === currentUserId}
                />
              ))}
            </ul>
          )}
        </div>
      </section>

      <section>
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>
          Invitations
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {pending.length} pending
          </span>
        </h2>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          Someone you have invited has <strong>no account yet</strong>. An account is
          created only when they open the link and set a password.
        </p>

        <div style={{ border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
          {invitations.length === 0 ? (
            <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
              No invitations yet.
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {invitations.map((invitation) => (
                <InvitationRow key={invitation.id} invitation={invitation} />
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function InviteForm({
  roles,
  canManageRoles,
}: {
  roles: readonly RoleOption[];
  canManageRoles: boolean;
}) {
  const [state, action, pending] = useActionState(inviteStaffAction, initialStaffState);
  const [copied, setCopied] = useState(false);
  /*
   * Which role the person is being invited as. `NEW_ROLE` means "they are a Bartender,
   * and no such role exists yet" — the role is created from the chosen template and
   * the invitation goes out on it in one step (client decision 2026-12-25).
   */
  const [roleChoice, setRoleChoice] = useState('');
  const creatingRole = wantsNewRole(roleChoice);
  const assignableRoles = roles.filter((role) => role.assignable);

  const hasErrors = Object.keys(state.fieldErrors).length > 0;

  return (
    <section>
      <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>Invite someone</h2>
      <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
        They receive a link, choose their own password, and join. No account is created
        until they accept.
      </p>

      <form
        action={action}
        style={{
          display: 'grid',
          gap: '0.75rem',
          padding: '1rem',
          border: '1px solid var(--color-border)',
          borderRadius: 10,
          background: '#fff',
        }}
      >
        {hasErrors && (
          <div
            role="alert"
            style={{
              padding: '0.625rem 0.75rem',
              background: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger-border)',
              borderRadius: 6,
              color: 'var(--color-danger)',
              fontSize: '0.8125rem',
            }}
          >
            {state.message}
          </div>
        )}

        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))' }}>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor="invite-name" style={labelStyle}>
              Name
            </label>
            <input
              id="invite-name"
              name="displayName"
              required
              placeholder="Ada Okafor"
              aria-invalid={state.fieldErrors['displayName'] ? true : undefined}
              style={inputStyle(Boolean(state.fieldErrors['displayName']))}
            />
            {state.fieldErrors['displayName'] !== undefined && (
              <p style={errorStyle}>{state.fieldErrors['displayName']}</p>
            )}
          </div>

          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor="invite-email" style={labelStyle}>
              Email
            </label>
            <input
              id="invite-email"
              name="email"
              type="email"
              required
              placeholder="ada@example.com"
              autoComplete="off"
              aria-invalid={state.fieldErrors['email'] ? true : undefined}
              style={inputStyle(Boolean(state.fieldErrors['email']))}
            />
            {state.fieldErrors['email'] !== undefined && (
              <p style={errorStyle}>{state.fieldErrors['email']}</p>
            )}
          </div>

          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor="invite-role" style={labelStyle}>
              Role
            </label>
            <select
              id="invite-role"
              name="roleId"
              required
              value={roleChoice}
              onChange={(event) => setRoleChoice(event.target.value)}
              aria-invalid={state.fieldErrors['roleId'] ? true : undefined}
              style={inputStyle(Boolean(state.fieldErrors['roleId']))}
            >
              <option value="" disabled>
                Choose a role
              </option>
              {assignableRoles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name} ({role.permissionCount} permissions)
                </option>
              ))}
              {roles.some((role) => !role.assignable) && (
                <optgroup label="Not available to you">
                  {roles
                    .filter((role) => !role.assignable)
                    .map((role) => (
                      <option key={role.id} value={role.id} disabled>
                        {role.name} — has permissions you do not hold
                      </option>
                    ))}
                </optgroup>
              )}
              {canManageRoles && (
                <option value={NEW_ROLE_OPTION}>+ New role (e.g. Bartender)…</option>
              )}
            </select>
            {state.fieldErrors['roleId'] !== undefined && (
              <p style={errorStyle}>{state.fieldErrors['roleId']}</p>
            )}
          </div>
        </div>

        {creatingRole && (
          <div
            style={{
              display: 'grid',
              gap: '0.75rem',
              gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
              padding: '0.75rem',
              border: '1px solid var(--color-border)',
              borderRadius: 8,
              background: 'var(--color-bg)',
            }}
          >
            <div style={{ display: 'grid', gap: '0.25rem' }}>
              <label htmlFor="invite-new-role-name" style={labelStyle}>
                New role name
              </label>
              <input
                id="invite-new-role-name"
                name="newRoleName"
                required
                placeholder="Bartender"
                autoComplete="off"
                aria-invalid={state.fieldErrors['newRoleName'] ? true : undefined}
                style={inputStyle(Boolean(state.fieldErrors['newRoleName']))}
              />
              {state.fieldErrors['newRoleName'] !== undefined && (
                <p style={errorStyle}>{state.fieldErrors['newRoleName']}</p>
              )}
            </div>

            <div style={{ display: 'grid', gap: '0.25rem' }}>
              <label htmlFor="invite-template-role" style={labelStyle}>
                Start from
              </label>
              <select
                id="invite-template-role"
                name="templateRoleId"
                required
                defaultValue=""
                aria-invalid={state.fieldErrors['templateRoleId'] ? true : undefined}
                style={inputStyle(Boolean(state.fieldErrors['templateRoleId']))}
              >
                <option value="" disabled>
                  Copy permissions from
                </option>
                {assignableRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name} ({role.permissionCount} permissions)
                  </option>
                ))}
              </select>
              {state.fieldErrors['templateRoleId'] !== undefined && (
                <p style={errorStyle}>{state.fieldErrors['templateRoleId']}</p>
              )}
              <p style={{ margin: 0, fontSize: '0.6875rem', color: 'var(--color-text-subtle)' }}>
                The new role copies these permissions; fine-tune them on Roles and permissions
                afterwards.
              </p>
            </div>
          </div>
        )}

        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Creating…' : creatingRole ? 'Create role and invite' : 'Create invitation'}
        </button>
      </form>

      {/* Shown once. It cannot be retrieved later, because only its digest is stored. */}
      {state.invitationLink !== null && (
        <div
          role="status"
          style={{
            marginTop: '0.75rem',
            padding: '1rem',
            background: 'var(--color-success-bg)',
            border: '1px solid var(--color-success-border)',
            borderRadius: 8,
          }}
        >
          <p style={{ margin: '0 0 0.375rem', fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-success)' }}>
            {state.message}
          </p>
          <p style={{ margin: '0 0 0.5rem', fontSize: '0.8125rem', color: 'var(--color-success)' }}>
            {state.emailSent === true ? (
              <>
                The link is also in their inbox. You can send it yourself as a backup.{' '}
                <strong>It is shown once and cannot be recovered</strong> — if it is lost, revoke
                the invitation and create a new one.
              </>
            ) : (
              <>
                Send this link to them. <strong>It is shown once and cannot be recovered</strong> —
                if it is lost, revoke the invitation and create a new one.
              </>
            )}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'stretch', flexWrap: 'wrap' }}>
            <input
              readOnly
              value={state.invitationLink}
              aria-label="Invitation link"
              onFocus={(event) => event.currentTarget.select()}
              style={{ ...inputStyle(false), flex: '1 1 18rem', fontFamily: 'ui-monospace, monospace', fontSize: '0.75rem' }}
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(state.invitationLink ?? '').then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
              }}
              style={secondaryButtonStyle}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function MemberRow({
  member,
  venues,
  roles,
  isSelf,
}: {
  member: MemberView;
  venues: readonly VenueOption[];
  roles: readonly RoleOption[];
  isSelf: boolean;
}) {
  const [state, action, pending] = useActionState(setMemberStatusAction, initialStaffState);
  const nextStatus = member.status === 'disabled' ? 'active' : 'disabled';

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.75rem 1rem',
        borderTop: '1px solid var(--color-border)',
        opacity: member.status === 'disabled' ? 0.6 : 1,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
          {member.displayName === '' ? member.email : member.displayName}
          {member.isOwner && (
            <span
              style={{
                marginLeft: '0.5rem',
                padding: '0.0625rem 0.375rem',
                fontSize: '0.6875rem',
                fontWeight: 600,
                borderRadius: 4,
                border: '1px solid var(--color-success-border)',
                background: 'var(--color-success-bg)',
                color: '#1e40af',
              }}
            >
              Owner
            </span>
          )}
          {isSelf && (
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>(you)</span>
          )}
          {member.status === 'disabled' && (
            <span
              style={{
                marginLeft: '0.5rem',
                padding: '0.0625rem 0.375rem',
                fontSize: '0.6875rem',
                fontWeight: 600,
                borderRadius: 4,
                border: '1px solid var(--color-danger-border)',
                background: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
              }}
            >
              Disabled
            </span>
          )}
        </p>
        <p style={{ margin: '0.0625rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          {member.email} · {member.roleName}
        </p>
        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: '0.25rem 0 0',
              fontSize: '0.75rem',
              color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
            }}
          >
            {state.message}
          </p>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.5rem', justifyItems: 'end' }}>
        <VenueAssignForm member={member} venues={venues} />
        {!member.isOwner && <RoleAssignForm member={member} roles={roles} />}
        {!member.isOwner && <MemberPermissionsEditor member={member} />}
        <form action={action}>
          <input type="hidden" name="memberId" value={member.id} />
          <input type="hidden" name="status" value={nextStatus} />
          <button
            type="submit"
            disabled={pending || (isSelf && nextStatus === 'disabled')}
            title={isSelf && nextStatus === 'disabled' ? 'You cannot disable your own account' : undefined}
            style={{
              padding: '0.25rem 0.5rem',
              background: '#fff',
              border: '1px solid var(--color-border-strong)',
              borderRadius: 5,
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: pending || (isSelf && nextStatus === 'disabled') ? 'not-allowed' : 'pointer',
              color: nextStatus === 'disabled' ? 'var(--color-danger)' : 'var(--color-success)',
              opacity: isSelf && nextStatus === 'disabled' ? 0.4 : 1,
            }}
          >
            {nextStatus === 'disabled' ? 'Disable' : 'Re-enable'}
          </button>
        </form>
      </div>
    </li>
  );
}

/**
 * Venue assignment control for one member (FR-042).
 *
 * Shows a checkbox per venue. Saving replaces the member's `member_venues` set with
 * the ticked venues; unticking everything clears their venue scope, which limits them
 * to nothing (fail closed) unless their role is business-wide.
 */
function VenueAssignForm({
  member,
  venues,
}: {
  member: MemberView;
  venues: readonly VenueOption[];
}) {
  const [state, action, pending] = useActionState(setMemberVenuesAction, initialStaffState);

  if (venues.length === 0) {
    return (
      <p style={{ margin: 0, fontSize: '0.6875rem', color: 'var(--color-text-subtle)' }}>
        Add a venue to assign this member.
      </p>
    );
  }

  return (
    <form action={action} style={{ display: 'grid', gap: '0.375rem', justifyItems: 'end' }}>
      <input type="hidden" name="memberId" value={member.id} />
      <fieldset
        style={{
          border: '1px solid var(--color-border)',
          borderRadius: 6,
          padding: '0.375rem 0.5rem',
          margin: 0,
          display: 'flex',
          gap: '0.625rem',
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <legend style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--color-text-muted)', padding: '0 0.25rem' }}>
          Venues
        </legend>
        {venues.map((venue) => (
          <label
            key={venue.id}
            style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem' }}
          >
            <input
              type="checkbox"
              name="venueIds"
              value={venue.id}
              defaultChecked={member.venueIds.includes(venue.id)}
            />
            {venue.name}
          </label>
        ))}
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.2rem 0.5rem',
            background: '#fff',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 5,
            fontSize: '0.6875rem',
            fontWeight: 600,
            cursor: pending ? 'not-allowed' : 'pointer',
          }}
        >
          {pending ? '…' : 'Save venues'}
        </button>
      </fieldset>
      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.6875rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

/**
 * Change an existing member's role (client decision 2026-12-25).
 *
 * The role was fixed at invitation time before this. That left two dead ends: a role
 * renamed to suit one person ("Bartender") could not be given to the next joiner
 * without re-inviting, and a role could not be deleted while anyone held it because the
 * delete message says "move them to another role first" and no control did.
 *
 * Only roles the actor could assign are offered; the rest are shown disabled with the
 * reason so it is not a silent omission. Moving to a different role clears the person's
 * per-person permission overrides (the confirm text says so) because overrides are a
 * difference against the OLD base role.
 */
function RoleAssignForm({
  member,
  roles,
}: {
  member: MemberView;
  roles: readonly RoleOption[];
}) {
  const [state, action, pending] = useActionState(setMemberRoleAction, initialStaffState);
  const [selected, setSelected] = useState(member.roleId);
  const changing = selected !== member.roleId;
  const hasOverrides = member.permissionOverrides.length > 0;

  const assignable = roles.filter((role) => role.assignable);
  if (roles.length === 0) return null;

  return (
    <form action={action} style={{ display: 'grid', gap: '0.375rem', justifyItems: 'end' }}>
      <input type="hidden" name="memberId" value={member.id} />
      <div style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <label
          htmlFor={`member-role-${member.id}`}
          style={{ fontSize: '0.6875rem', color: 'var(--color-text-muted)' }}
        >
          Role
        </label>
        <select
          id={`member-role-${member.id}`}
          name="roleId"
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          style={{
            padding: '0.2rem 0.375rem',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 5,
            fontSize: '0.6875rem',
            fontFamily: 'inherit',
            background: '#fff',
            maxWidth: '11rem',
          }}
        >
          {assignable.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
          {roles
            .filter((role) => !role.assignable)
            .map((role) => (
              <option key={role.id} value={role.id} disabled>
                {role.name} (not assignable by you)
              </option>
            ))}
        </select>
        <button
          type="submit"
          disabled={pending || !changing}
          style={{
            padding: '0.2rem 0.5rem',
            background: '#fff',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 5,
            fontSize: '0.6875rem',
            fontWeight: 600,
            cursor: pending || !changing ? 'not-allowed' : 'pointer',
            opacity: pending || !changing ? 0.5 : 1,
          }}
        >
          {pending ? '…' : 'Change role'}
        </button>
      </div>
      {changing && hasOverrides && (
        <p style={{ margin: 0, fontSize: '0.6875rem', color: 'var(--color-danger)', maxWidth: '22rem', textAlign: 'right' }}>
          Changing role clears this person’s {member.permissionOverrides.length} per-person
          permission change(s) — they will get exactly the new role’s permissions.
        </p>
      )}
      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.6875rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
            maxWidth: '22rem',
            textAlign: 'right',
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

/**
 * Per-person permissions editor (client decision 2026-12-24).
 *
 * The role is the base. This lets the owner add or remove individual permissions for
 * THIS one person without touching anyone else on the same role. The checkboxes show
 * the person's effective set; saving stores only the difference from the role.
 */
function MemberPermissionsEditor({ member }: { member: MemberView }) {
  const [state, action, pending] = useActionState(setMemberPermissionsAction, initialStaffState);
  const [open, setOpen] = useState(false);

  const roleSet = new Set(member.rolePermissions);
  const effective = new Set<string>(member.rolePermissions);
  for (const override of member.permissionOverrides) {
    if (override.granted) effective.add(override.permission);
    else effective.delete(override.permission);
  }
  const changedCount = member.permissionOverrides.length;

  return (
    <div style={{ display: 'grid', gap: '0.375rem', justifyItems: 'end' }}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        style={{
          padding: '0.25rem 0.5rem',
          background: '#fff',
          border: '1px solid var(--color-border-strong)',
          borderRadius: 5,
          fontSize: '0.75rem',
          fontWeight: 600,
          cursor: 'pointer',
          color: 'var(--color-text)',
        }}
      >
        {open ? 'Close permissions' : `Permissions${changedCount > 0 ? ` (${changedCount} changed)` : ''}`}
      </button>

      {open && (
        <form
          action={action}
          style={{
            display: 'grid',
            gap: '0.5rem',
            padding: '0.75rem',
            border: '1px solid var(--color-border)',
            borderRadius: 8,
            background: 'var(--color-bg)',
            maxWidth: '30rem',
            textAlign: 'left',
          }}
        >
          <input type="hidden" name="memberId" value={member.id} />
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
            Base role: <strong>{member.roleName}</strong>. Tick or untick to change what{' '}
            {member.displayName || member.email} may do. This only affects this person.
          </p>

          {PERMISSION_GROUPS.map((group) => (
            <fieldset
              key={group.key}
              style={{ margin: 0, padding: '0.375rem 0.5rem', border: '1px solid var(--color-border)', borderRadius: 6 }}
            >
              <legend style={{ fontSize: '0.6875rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-subtle)' }}>
                {group.label}
              </legend>
              <div style={{ display: 'grid', gap: '0.25rem' }}>
                {group.permissions.map((permission: Permission) => {
                  const inRole = roleSet.has(permission);
                  const checked = effective.has(permission);
                  const differs = inRole !== checked;
                  return (
                    <label
                      key={permission}
                      data-permission={permission}
                      style={{
                        display: 'flex',
                        gap: '0.375rem',
                        alignItems: 'flex-start',
                        fontSize: '0.75rem',
                        color: differs ? 'var(--color-text)' : 'var(--color-text-muted)',
                        fontWeight: differs ? 600 : 400,
                      }}
                    >
                      <input
                        type="checkbox"
                        name="permissions"
                        value={permission}
                        defaultChecked={checked}
                        style={{ marginTop: '0.125rem' }}
                      />
                      <span>
                        {permissionLabel(permission)}
                        {differs && (
                          <span style={{ marginLeft: '0.25rem', color: checked ? 'var(--color-success)' : 'var(--color-danger)' }}>
                            ({checked ? 'added' : 'removed'})
                          </span>
                        )}
                        <span style={{ display: 'block', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
                          {permissionDescription(permission)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}

          <button
            type="submit"
            disabled={pending}
            style={{
              padding: '0.375rem 0.75rem',
              background: 'var(--color-text)',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: pending ? 'not-allowed' : 'pointer',
              justifySelf: 'start',
            }}
          >
            {pending ? 'Saving…' : 'Save permissions'}
          </button>

          {state.message !== null && (
            <p
              role="status"
              style={{
                margin: 0,
                fontSize: '0.75rem',
                color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
              }}
            >
              {state.message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

function InvitationRow({ invitation }: { invitation: InvitationView }) {
  const [state, action, pending] = useActionState(revokeInvitationAction, initialStaffState);
  const [deleteState, deleteAction, deleting] = useActionState(
    deleteInvitationAction,
    initialStaffState,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const label = invitation.isExpired
    ? 'Expired'
    : invitation.status === 'pending'
      ? 'Pending'
      : invitation.status === 'accepted'
        ? 'Accepted'
        : 'Revoked';

  const tone =
    invitation.isExpired || invitation.status === 'expired'
      ? { background: 'var(--color-border)', border: 'var(--color-border)', color: 'var(--color-text-muted)' }
      : invitation.status === 'accepted'
        ? { background: 'var(--color-success-bg)', border: 'var(--color-success-border)', color: 'var(--color-success)' }
        : invitation.status === 'revoked'
          ? { background: 'var(--color-danger-bg)', border: 'var(--color-danger-border)', color: 'var(--color-danger)' }
          : { background: 'var(--color-warning-bg)', border: 'var(--color-warning-border)', color: 'var(--color-warning)' };

  // Only an outstanding, unexpired invitation can be revoked. The Delete control is
  // shown for every row that is not accepted: deleting a mistyped or revoked entry is
  // the whole point, and an accepted one is history (see the action).
  const canRevoke = invitation.status === 'pending' && !invitation.isExpired;
  const canDelete = invitation.status !== 'accepted';

  return (
    <li
      style={{
        display: 'grid',
        gap: '0.5rem',
        padding: '0.75rem 1rem',
        borderTop: '1px solid var(--color-border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: '0.9375rem' }}>
            {invitation.displayName === '' ? invitation.email : invitation.displayName}
            <span
              style={{
                marginLeft: '0.5rem',
                padding: '0.0625rem 0.375rem',
                fontSize: '0.6875rem',
                fontWeight: 600,
                borderRadius: 4,
                border: `1px solid ${tone.border}`,
                background: tone.background,
                color: tone.color,
              }}
            >
              {label}
            </span>
          </p>
          <p style={{ margin: '0.0625rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
            {invitation.email} · {invitation.roleName} · expires {formatDate(invitation.expiresAt)}
          </p>
          {state.message !== null && (
            <p
              role="status"
              style={{
                margin: '0.25rem 0 0',
                fontSize: '0.75rem',
                color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
              }}
            >
              {state.message}
            </p>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
          {canRevoke && (
            <form action={action}>
              <input type="hidden" name="invitationId" value={invitation.id} />
              <button
                type="submit"
                disabled={pending}
                style={{
                  padding: '0.25rem 0.5rem',
                  background: '#fff',
                  border: '1px solid var(--color-border-strong)',
                  borderRadius: 5,
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: pending ? 'not-allowed' : 'pointer',
                  color: 'var(--color-danger)',
                }}
              >
                {pending ? 'Revoking…' : 'Revoke'}
              </button>
            </form>
          )}
          {canDelete && !confirmOpen && (
            <button
              type="button"
              onClick={() => {
                setTyped('');
                setConfirmOpen(true);
              }}
              aria-expanded={confirmOpen}
              style={{
                padding: '0.25rem 0.5rem',
                background: '#fff',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 5,
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
                color: 'var(--color-danger)',
              }}
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {confirmOpen && canDelete && (
        <form
          action={deleteAction}
          aria-label={`Confirm deleting the invitation for ${invitation.email}`}
          style={{
            display: 'grid',
            gap: '0.5rem',
            padding: '0.75rem',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 8,
            background: 'var(--color-danger-bg)',
            maxWidth: '28rem',
          }}
        >
          <input type="hidden" name="invitationId" value={invitation.id} />
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text)', lineHeight: 1.45 }}>
            Delete the invitation for <strong>{invitation.email}</strong>? It is removed from the
            list permanently. This cannot be undone.
            {invitation.status === 'pending' &&
              ' Its link stops working immediately — if you only want to cancel it, Revoke keeps the record.'}
          </p>
          <label
            htmlFor={`confirm-delete-${invitation.id}`}
            style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text)' }}
          >
            Type {DELETE_CONFIRM_WORD} to confirm
          </label>
          <input
            id={`confirm-delete-${invitation.id}`}
            name="confirmDelete"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={deleteState.fieldErrors['confirmDelete'] !== undefined ? true : undefined}
            style={inputStyle(deleteState.fieldErrors['confirmDelete'] !== undefined)}
          />
          <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={deleting || !isDeleteConfirmed(typed)}
              style={{
                padding: '0.375rem 0.625rem',
                background: deleting || !isDeleteConfirmed(typed) ? '#e5c4c0' : 'var(--color-danger)',
                border: '1px solid var(--color-danger)',
                borderRadius: 5,
                color: '#fff',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: deleting || !isDeleteConfirmed(typed) ? 'not-allowed' : 'pointer',
              }}
            >
              {deleting ? 'Deleting…' : 'Delete invitation'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              style={{
                padding: '0.375rem 0.625rem',
                background: '#fff',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 5,
                fontSize: '0.75rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
          {deleteState.message !== null && (
            <p
              role="status"
              style={{
                margin: 0,
                fontSize: '0.75rem',
                color: deleteState.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
              }}
            >
              {deleteState.message}
            </p>
          )}
        </form>
      )}
    </li>
  );
}

/** Locale-free date, so server and client cannot disagree about formatting. */
function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const labelStyle: React.CSSProperties = { fontSize: '0.8125rem', fontWeight: 600 };
const errorStyle: React.CSSProperties = { margin: 0, fontSize: '0.75rem', color: '#dc2626' };

const primaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: 'var(--color-accent)',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
  justifySelf: 'start',
};

const secondaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: '#fff',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
};

function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.5rem 0.625rem',
    border: `1px solid ${invalid ? '#dc2626' : 'var(--color-border-strong)'}`,
    borderRadius: 6,
    fontSize: '0.875rem',
    width: '100%',
    fontFamily: 'inherit',
    background: '#fff',
  };
}
