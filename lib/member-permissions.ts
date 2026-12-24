/**
 * Per-member permission overrides (client decision 2026-12-24).
 *
 * ## What the client asked for
 *
 * > "to have a base permission per staff role, with options to edit the permission of
 * >  that one staff so each staffs permissions dont necessarily have to be the same one
 * >  can be modified any time by adding or removing certain permissions depending on
 * >  the owners configuration for that staff."
 *
 * ## The model
 *
 * A staff member's **role** is the base permission set. On top of that, the owner may
 * add or remove individual permissions **for that one person only** — a row in
 * `member_permission_overrides` with `granted = true` (add) or `false` (remove).
 *
 * Effective permissions = role permissions, then every override applied:
 *
 *   - `granted = true`  → the permission is present, even if the role lacks it.
 *   - `granted = false` → the permission is absent, even if the role has it.
 *
 * This is what lets one Manager be "Manager but cannot edit the menu" without changing
 * the Manager role for everybody else on it.
 *
 * ## Why overrides are stored as rows rather than a copied permission list
 *
 * A copied list would silently go stale the moment the role changes — an owner who adds
 * a permission to the Manager role would expect every Manager to gain it, except the
 * ones whose list was frozen. Storing only the *difference* keeps the role as the single
 * base and makes "what changed for this person" answerable in one query.
 *
 * ## The owner is never overridden
 *
 * An owner holds every permission by definition (`buildActor` in `lib/policy.ts`). An
 * override row for an owner is ignored rather than honoured, so the business can never
 * be locked out of its own administration by a stray `granted = false`.
 */

import { ALL_PERMISSIONS, isPermission, type Permission } from './permissions';

export interface PermissionOverride {
  readonly permission: string;
  readonly granted: boolean;
}

/**
 * The effective permission set for one member.
 *
 * Pure and synchronous so it is cheap to call on every request and exhaustive to
 * unit-test. Unknown permission strings are ignored — a stale row for a permission that
 * no longer exists must not grant anything.
 */
export function effectivePermissions(
  rolePermissions: readonly string[],
  overrides: readonly PermissionOverride[],
  isOwner: boolean,
): Set<Permission> {
  // An owner holds everything; overrides never reduce that.
  if (isOwner) return new Set(ALL_PERMISSIONS);

  const result = new Set<Permission>();
  for (const permission of rolePermissions) {
    if (isPermission(permission)) result.add(permission);
  }

  for (const override of overrides) {
    if (!isPermission(override.permission)) continue;
    if (override.granted) result.add(override.permission);
    else result.delete(override.permission);
  }

  return result;
}

/**
 * What the owner sees on the per-person editor: for each permission, whether the role
 * grants it and whether this person's override adds or removes it.
 *
 * `state` is one of:
 *   - `'role'`   — the role grants it, no override
 *   - `'added'`  — the role does not grant it, but this person has it (granted = true)
 *   - `'removed'`— the role grants it, but this person does not (granted = false)
 *   - `'none'`   — neither the role nor an override grants it
 */
export type PermissionState = 'role' | 'added' | 'removed' | 'none';

export interface PermissionRow {
  readonly permission: Permission;
  readonly state: PermissionState;
}

export function describePermissions(
  rolePermissions: readonly string[],
  overrides: readonly PermissionOverride[],
): PermissionRow[] {
  const roleSet = new Set(rolePermissions.filter(isPermission));
  const overrideByPermission = new Map<string, boolean>();
  for (const override of overrides) {
    if (isPermission(override.permission)) overrideByPermission.set(override.permission, override.granted);
  }

  return ALL_PERMISSIONS.map((permission) => {
    const inRole = roleSet.has(permission);
    const override = overrideByPermission.get(permission);

    let state: PermissionState;
    if (override === true) state = 'added';
    else if (override === false) state = 'removed';
    else state = inRole ? 'role' : 'none';

    return { permission, state };
  });
}

/**
 * Turn a submitted checkbox set into the override rows to store.
 *
 * The editor sends the full desired permission set for this person. We compare it with
 * the role's base and store only the differences:
 *
 *   - wanted but not in the role  → `granted = true`
 *   - in the role but not wanted  → `granted = false`
 *   - otherwise                   → no row (the role decides)
 *
 * This keeps the table minimal and means a later change to the role flows through to
 * everyone except where the owner explicitly pinned a difference.
 */
export function overridesFromSelection(
  rolePermissions: readonly string[],
  wanted: readonly string[],
): { readonly permission: Permission; readonly granted: boolean }[] {
  const roleSet = new Set(rolePermissions.filter(isPermission));
  const wantedSet = new Set(wanted.filter(isPermission));

  const rows: { permission: Permission; granted: boolean }[] = [];

  for (const permission of ALL_PERMISSIONS) {
    const inRole = roleSet.has(permission);
    const isWanted = wantedSet.has(permission);
    if (isWanted && !inRole) rows.push({ permission, granted: true });
    else if (!isWanted && inRole) rows.push({ permission, granted: false });
  }

  return rows;
}
