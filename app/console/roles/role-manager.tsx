'use client';

/**
 * Role editor (FR-041).
 *
 * ## What an owner can do here
 *
 *   - Edit **any** role, including the five that arrived pre-filled.
 *   - Create a role from scratch.
 *   - **Copy** an existing role and adjust it — the common case, because most custom
 *     roles are "like Kitchen but also stock".
 *   - Delete a role, provided nobody holds it and it is not the last one that can
 *     manage the business.
 *
 * Nothing is hardcoded. The presets are templates that happen to arrive pre-ticked,
 * not a fixed menu.
 *
 * ## Why permissions are grouped and counted
 *
 * Thirty-plus checkboxes in one column is unusable, so they are grouped by the area of
 * the business they affect. Each group shows "3 of 12" so an owner can see the shape of
 * a role at a glance without reading every label.
 *
 * ## Why the escalation warning is shown before submitting
 *
 * A permission the actor does not hold is disabled, with the reason inline. Letting them
 * tick it and then failing the save would be a worse experience and teaches nothing.
 */

import { useActionState, useMemo, useState } from 'react';
import { PERMISSION_GROUPS, type PermissionGroup } from '@/lib/roles';
import type { Permission } from '@/lib/permissions';
import {
  createRoleAction,
  deleteRoleAction,
  duplicateRoleAction,
  updateRoleAction,
} from './actions';
import { initialRoleState } from './state';

export interface RoleView {
  readonly id: string;
  readonly name: string;
  readonly isPreset: boolean;
  readonly permissions: readonly Permission[];
  /** How many people hold this role — deleting is refused while this is above zero. */
  readonly memberCount: number;
}

export function RoleManager({
  roles,
  actorPermissions,
  isOwner,
}: {
  roles: readonly RoleView[];
  actorPermissions: readonly Permission[];
  isOwner: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  /*
   * The set of permissions this actor may hand out. An owner holds everything by
   * definition, so the whole catalogue is grantable for them.
   */
  const grantable = useMemo(
    () => new Set<Permission>(isOwner ? undefined : actorPermissions),
    [actorPermissions, isOwner],
  );

  const totalPermissions = PERMISSION_GROUPS.reduce(
    (sum, group) => sum + group.permissions.length,
    0,
  );

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '1.125rem' }}>
          Roles
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {roles.length} · {totalPermissions} permissions available
          </span>
        </h2>
        {!creating && (
          <button type="button" onClick={() => setCreating(true)} style={primaryButtonStyle}>
            New role
          </button>
        )}
      </div>

      {creating && (
        <RoleForm
          mode="create"
          groups={PERMISSION_GROUPS}
          grantable={grantable}
          isOwner={isOwner}
          initialName=""
          initialPermissions={[]}
          onDone={() => setCreating(false)}
        />
      )}

      <div style={{ display: 'grid', gap: '0.75rem' }}>
        {roles.map((role) =>
          editingId === role.id ? (
            <RoleForm
              key={role.id}
              mode="edit"
              roleId={role.id}
              groups={PERMISSION_GROUPS}
              grantable={grantable}
              isOwner={isOwner}
              initialName={role.name}
              initialPermissions={role.permissions}
              memberCount={role.memberCount}
              onDone={() => setEditingId(null)}
            />
          ) : (
            <RoleCard
              key={role.id}
              role={role}
              onEdit={() => {
                setCreating(false);
                setEditingId(role.id);
              }}
            />
          ),
        )}
      </div>
    </div>
  );
}

function RoleCard({
  role,
  onEdit,
}: {
  role: RoleView;
  onEdit: () => void;
}) {
  const [duplicateState, duplicate] = useActionState(duplicateRoleAction, initialRoleState);
  const [deleteState, remove] = useActionState(deleteRoleAction, initialRoleState);

  const canManageBusiness = role.permissions.includes('business.manage');

  return (
    <section
      style={{
        border: '1px solid var(--color-border)',
        borderRadius: 10,
        background: '#fff',
        padding: '1rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
            {role.name}
            {role.isPreset && (
              <span style={{ marginLeft: '0.5rem' }}>
                <Chip tone="neutral">Template</Chip>
              </span>
            )}
            {canManageBusiness && (
              <span style={{ marginLeft: '0.5rem' }}>
                <Chip tone="info">Can manage the business</Chip>
              </span>
            )}
          </p>
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
            {role.permissions.length} permissions ·{' '}
            {role.memberCount === 0
              ? 'nobody holds this role'
              : `${role.memberCount} ${role.memberCount === 1 ? 'person' : 'people'}`}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={onEdit} style={secondaryButtonStyle}>
            Edit
          </button>

          <form action={duplicate} style={{ display: 'inline' }}>
            <input type="hidden" name="roleId" value={role.id} />
            <SmallButton>Copy</SmallButton>
          </form>

          {/* Deleting is only offered when it cannot strand anyone. The server refuses
              regardless; hiding the button avoids offering an action that must fail. */}
          {role.memberCount === 0 && (
            <form action={remove} style={{ display: 'inline' }}>
              <input type="hidden" name="roleId" value={role.id} />
              <SmallButton tone="danger">Delete</SmallButton>
            </form>
          )}
        </div>
      </div>

      <PermissionSummary permissions={role.permissions} />

      {duplicateState.message !== null && (
        <Feedback status={duplicateState.status} message={duplicateState.message} />
      )}
      {deleteState.message !== null && (
        <Feedback status={deleteState.status} message={deleteState.message} />
      )}
    </section>
  );
}

/** Compact "what this role can do" summary, grouped, so the card is readable at a glance. */
function PermissionSummary({ permissions }: { permissions: readonly Permission[] }) {
  const held = new Set(permissions);

  return (
    <div style={{ marginTop: '0.75rem', display: 'grid', gap: '0.25rem' }}>
      {PERMISSION_GROUPS.map((group) => {
        const count = group.permissions.filter((permission) => held.has(permission)).length;
        if (count === 0) return null;

        return (
          <p key={group.key} style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
            <span style={{ fontWeight: 600 }}>{group.label}</span>{' '}
            <span style={{ color: 'var(--color-text-subtle)' }}>
              {count}/{group.permissions.length}
            </span>
          </p>
        );
      })}
    </div>
  );
}

function RoleForm({
  mode,
  roleId,
  groups,
  grantable,
  isOwner,
  initialName,
  initialPermissions,
  memberCount,
  onDone,
}: {
  mode: 'create' | 'edit';
  roleId?: string;
  groups: readonly PermissionGroup[];
  grantable: ReadonlySet<Permission>;
  isOwner: boolean;
  initialName: string;
  initialPermissions: readonly Permission[];
  memberCount?: number;
  onDone: () => void;
}) {
  const action = mode === 'create' ? createRoleAction : updateRoleAction;
  const [state, formAction, pending] = useActionState(action, initialRoleState);

  const [name, setName] = useState(initialName);
  const [selected, setSelected] = useState<Set<Permission>>(new Set(initialPermissions));

  const hasErrors = Object.keys(state.fieldErrors).length > 0;

  function toggle(permission: Permission) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(permission)) next.delete(permission);
      else next.add(permission);
      return next;
    });
  }

  function toggleGroup(group: PermissionGroup) {
    // `grantable` may exclude some permissions; only toggle the ones this actor may
    // hand out, or "select all" would select something the save will refuse.
    const available = group.permissions.filter((permission) => isOwner || grantable.has(permission));
    const allSelected = available.every((permission) => selected.has(permission));

    setSelected((previous) => {
      const next = new Set(previous);
      for (const permission of available) {
        if (allSelected) next.delete(permission);
        else next.add(permission);
      }
      return next;
    });
  }

  const total = groups.reduce((sum, group) => sum + group.permissions.length, 0);
  const selectedCount = selected.size;

  return (
    <form
      action={formAction}
      style={{
        border: `1px solid ${mode === 'edit' ? 'var(--color-accent)' : 'var(--color-border)'}`,
        borderRadius: 10,
        background: mode === 'edit' ? '#f8fbff' : '#fff',
        padding: '1rem',
        display: 'grid',
        gap: '1rem',
      }}
    >
      {roleId !== undefined && <input type="hidden" name="roleId" value={roleId} />}

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor={`role-name-${roleId ?? 'new'}`} style={labelStyle}>
          Role name
        </label>
        <input
          id={`role-name-${roleId ?? 'new'}`}
          name="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Night Porter"
          aria-invalid={state.fieldErrors['name'] ? true : undefined}
          aria-describedby={state.fieldErrors['name'] ? `role-name-error` : undefined}
          style={inputStyle(Boolean(state.fieldErrors['name']))}
        />
        {state.fieldErrors['name'] !== undefined && (
          <p id="role-name-error" style={errorStyle}>
            {state.fieldErrors['name']}
          </p>
        )}
        {mode === 'edit' && memberCount !== undefined && memberCount > 0 && (
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            Changing these permissions affects all {memberCount}{' '}
            {memberCount === 1 ? 'person' : 'people'} holding this role, immediately.
          </p>
        )}
      </div>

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

      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.5rem' }}>
          Permissions{' '}
          <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            ({selectedCount} of {total} selected)
          </span>
        </legend>

        <div style={{ display: 'grid', gap: '0.75rem' }}>
          {groups.map((group) => {
            const availableInGroup = group.permissions.filter(
              (permission) => isOwner || grantable.has(permission),
            );
            const selectedInGroup = group.permissions.filter((permission) =>
              selected.has(permission),
            ).length;

            return (
              <section
                key={group.key}
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 8,
                  padding: '0.75rem',
                  background: '#fff',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    marginBottom: '0.5rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600 }}>
                      {group.label}{' '}
                      <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)', fontSize: '0.75rem' }}>
                        {selectedInGroup}/{group.permissions.length}
                      </span>
                    </p>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                      {group.description}
                    </p>
                  </div>
                  {availableInGroup.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'var(--color-accent)',
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Toggle all
                    </button>
                  )}
                </div>

                <div style={{ display: 'grid', gap: '0.375rem' }}>
                  {group.permissions.map((permission) => {
                    const canGrant = isOwner || grantable.has(permission);
                    const id = `perm-${roleId ?? 'new'}-${permission.replace(/\./g, '-')}`;

                    return (
                      <label
                        key={permission}
                        htmlFor={id}
                        style={{
                          display: 'flex',
                          gap: '0.5rem',
                          alignItems: 'flex-start',
                          fontSize: '0.8125rem',
                          cursor: canGrant ? 'pointer' : 'not-allowed',
                          opacity: canGrant ? 1 : 0.5,
                        }}
                      >
                        <input
                          id={id}
                          type="checkbox"
                          name="permissions"
                          value={permission}
                          checked={selected.has(permission)}
                          disabled={!canGrant}
                          onChange={() => toggle(permission)}
                          style={{ marginTop: 2 }}
                        />
                        <span>
                          <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.75rem', color: 'var(--color-text)' }}>
                            {permission}
                          </span>
                          <span style={{ display: 'block', color: 'var(--color-text-subtle)' }}>
                            {permissionDescription(permission)}
                          </span>
                          {!canGrant && (
                            <span style={{ display: 'block', color: '#b45309', fontSize: '0.75rem' }}>
                              You do not have this permission, so you cannot grant it.
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </fieldset>

      {selectedCount === 0 && (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: '#b45309' }}>
          A role with no permissions cannot do anything. Choose at least one.
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Saving…' : mode === 'create' ? 'Create role' : 'Save changes'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Cancel
        </button>
      </div>

      {state.message !== null && !hasErrors && (
        <Feedback status={state.status} message={state.message} />
      )}
    </form>
  );
}

/** Descriptions are looked up from the catalogue via a prop-free import-free map. */
const DESCRIPTION_BY_PERMISSION: Record<string, string> = {
  'business.manage': 'Change business details, venues, and settings',
  'business.branding.publish': 'Edit and publish the customer-facing theme',
  'venue.manage': 'Create and edit venues',
  'service_point.activate': 'Open and close tables, rooms and courts',
  'menu.read': 'View the menu',
  'menu.edit': 'Create and edit categories, items, variants and modifiers',
  'order.read.venue': 'View orders for assigned venues only',
  'order.read.all': 'View orders across every venue',
  'order.accept': 'Accept a new order',
  'order.reject': 'Reject a new or accepted order',
  'order.prepare': 'Mark items as being prepared',
  'order.ready': 'Mark items as ready',
  'order.serve': 'Mark items as served',
  'order.cancel': 'Cancel an accepted or preparing order',
  'order.create.staff': 'Take an order on behalf of a guest',
  'payment.refund': 'Issue a refund',
  'wallet.view': 'See the business wallet balance and statement',
  'payout.request': 'Request a payout to the business bank account',
  'session.open': 'Open a service point for ordering',
  'session.close': 'Close a service point session',
  'booking.read': 'View court and room bookings',
  'booking.manage': 'Create and cancel bookings',
  'staff.manage': 'Invite, edit and deactivate staff',
  'role.manage': 'Create and edit roles and their permissions',
  'task.assign': 'Assign one-off tasks to staff',
  'task.complete': 'Complete assigned tasks and checklists',
  'checklist.manage': 'Create and edit shift checklists',
  'stock.read': 'View stock levels',
  'stock.adjust': 'Adjust stock levels manually',
  'report.sales': 'View sales reports',
  'report.staff': 'View staff activity reports',
  'customer.read': 'View customer records',
  'discount.manage': 'Create and edit discount codes',
};

function permissionDescription(permission: string): string {
  return DESCRIPTION_BY_PERMISSION[permission] ?? '';
}

function Feedback({ status, message }: { status: string; message: string }) {
  const isError = status === 'error';
  return (
    <p
      role="status"
      style={{
        margin: '0.5rem 0 0',
        padding: '0.5rem 0.75rem',
        borderRadius: 6,
        fontSize: '0.8125rem',
        background: isError ? 'var(--color-danger-bg)' : 'var(--color-success-bg)',
        border: `1px solid ${isError ? 'var(--color-danger-border)' : 'var(--color-success-border)'}`,
        color: isError ? 'var(--color-danger)' : 'var(--color-success)',
      }}
    >
      {message}
    </p>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone: 'neutral' | 'info' }) {
  const palette =
    tone === 'info'
      ? { background: 'var(--color-success-bg)', border: 'var(--color-success-border)', color: '#1e40af' }
      : { background: 'var(--color-border)', border: 'var(--color-border)', color: 'var(--color-text-muted)' };

  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0.0625rem 0.375rem',
        fontSize: '0.6875rem',
        fontWeight: 600,
        borderRadius: 4,
        border: `1px solid ${palette.border}`,
        background: palette.background,
        color: palette.color,
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

function SmallButton({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'danger';
}) {
  return (
    <button
      type="submit"
      style={{
        padding: '0.25rem 0.5rem',
        background: '#fff',
        border: '1px solid var(--color-border-strong)',
        borderRadius: 5,
        fontSize: '0.75rem',
        fontWeight: 600,
        cursor: 'pointer',
        color: tone === 'danger' ? 'var(--color-danger)' : '#334155',
      }}
    >
      {children}
    </button>
  );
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
    maxWidth: '24rem',
    fontFamily: 'inherit',
    background: '#fff',
  };
}
