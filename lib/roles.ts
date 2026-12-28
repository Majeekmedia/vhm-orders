/**
 * Role management (FR-041) — the business owner's own permission design.
 *
 * ## The client's requirement, verbatim
 *
 * > "we cannot fully know the roles some businesses need and some business owners might
 * > decide to limit or give more permissions to a certain staff, so it should be
 * > flexible for the business owner"
 *
 * That is correct, and it is the reason presets must not be a fixed menu. The presets
 * cover a restaurant; they do not cover a hotel with a night porter, a court with a
 * booking clerk, or a bar with a stock-only supervisor.
 *
 * ## The design this implements
 *
 *   - Every role is a row with a mutable permission set. **Nothing is hardcoded.**
 *   - The presets are **templates**: they arrive pre-filled because a blank
 *     permission matrix is unusable, but they are ordinary rows and can be renamed,
 *     re-scoped or deleted like any other.
 *   - An owner can create a role from scratch, or **duplicate** an existing one and
 *     adjust it — because "Kitchen but also sees stock" is a two-click job, not a
 *     30-checkbox job.
 *
 * ## The one rule that cannot be broken
 *
 * A business must always retain at least one role holding `business.manage`. Without it
 * nobody can administer the business — not even to grant the permission back. Recovery
 * would need a super-admin editing the database, which is exactly the class of failure
 * this rule prevents. `wouldOrphanBusiness` in `lib/policy.ts` enforces it.
 *
 * ## Why permissions are grouped for display
 *
 * Thirty-plus checkboxes in one list is unusable. They are grouped by the area of the
 * business they affect, because an owner thinks "what can this person do in the
 * kitchen", not "which of 36 strings do I tick".
 */

import {
  ALL_PERMISSIONS,
  filterValidPermissions,
  type Permission,
} from './permissions';
import { wouldOrphanBusiness } from './policy';

export interface PermissionGroup {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly permissions: readonly Permission[];
}

/**
 * Display groups.
 *
 * Deliberately explicit rather than derived from the permission name prefix: `order.*`
 * and `session.*` belong together conceptually, and a prefix rule would split them into
 * two confusing groups. Each permission must appear in exactly one group, which a test
 * asserts — an ungrouped permission would be invisible in the editor and therefore
 * impossible to grant.
 */
export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    key: 'business',
    label: 'Business settings',
    description: 'The business itself, its branding, and its venues.',
    permissions: ['business.manage', 'business.branding.publish', 'venue.manage'],
  },
  {
    key: 'menu',
    label: 'Menu',
    description: 'Categories, items, prices, variants and modifiers.',
    permissions: ['menu.read', 'menu.edit', 'menu.edit.station'],
  },
  {
    key: 'orders',
    label: 'Orders and service',
    description: 'Taking orders, moving them through the kitchen, serving them.',
    permissions: [
      'order.read.venue',
      'order.read.station',
      'order.read.all',
      'order.accept',
      'order.reject',
      'order.prepare',
      'order.ready',
      'order.serve',
      'order.cancel',
      'order.create.staff',
      'service_point.activate',
      'session.open',
      'session.close',
    ],
  },
  {
    key: 'money',
    label: 'Money',
    description: 'Refunds, the wallet and payouts.',
    permissions: ['payment.refund', 'wallet.view', 'payout.request'],
  },
  {
    key: 'bookings',
    label: 'Bookings',
    description: 'Court and room reservations.',
    permissions: ['booking.read', 'booking.manage'],
  },
  {
    key: 'staff',
    label: 'Staff and roles',
    description: 'Who works here, what they may do, and their shifts.',
    permissions: [
      'staff.manage',
      'role.manage',
      'station.manage',
      'task.assign',
      'task.complete',
      'checklist.manage',
    ],
  },
  {
    key: 'stock',
    label: 'Stock',
    description: 'Inventory levels and adjustments.',
    permissions: ['stock.read', 'stock.adjust'],
  },
  {
    key: 'reporting',
    label: 'Reports and customers',
    description: 'Sales figures, staff activity, customer records and discounts.',
    permissions: ['report.sales', 'report.staff', 'customer.read', 'discount.manage'],
  },
];

/** Permissions not covered by a group — surfaced by a test, never shown in the editor. */
export function ungroupedPermissions(): Permission[] {
  const grouped = new Set<string>(PERMISSION_GROUPS.flatMap((group) => group.permissions));
  return ALL_PERMISSIONS.filter((permission) => !grouped.has(permission));
}

/** Duplicates within the grouping, which would render a checkbox twice. */
export function duplicatedGroupedPermissions(): Permission[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const group of PERMISSION_GROUPS) {
    for (const permission of group.permissions) {
      if (seen.has(permission)) duplicates.add(permission);
      seen.add(permission);
    }
  }
  return [...duplicates] as Permission[];
}

/**
 * Plain-language names for permissions live with the permission catalogue itself
 * (`lib/permissions.ts`), so the role editor, the staff editor and any future screen
 * all read the same words. Re-exported here for the callers that already import
 * `@/lib/roles`.
 */
export { permissionDescription, permissionLabel } from './permissions';

// ── Role validation ───────────────────────────────────────────────────────

export interface RoleInput {
  readonly name: string;
  readonly permissions: readonly string[];
}

export interface RoleValidation {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly name: string;
  /** Unknown strings silently dropped; see `filterValidPermissions`. */
  readonly permissions: readonly Permission[];
}

export const ROLE_NAME_MAX = 40;

/**
 * Validate just the name of a role.
 *
 * Extracted from `validateRole` so the invite form's "new role" path can check the
 * name before it has a permission set chosen — one length rule, not two copies.
 */
export function validateRoleName(
  input: string,
): { readonly valid: boolean; readonly name: string; readonly error?: string } {
  const name = input.trim();
  if (name.length === 0) {
    return { valid: false, name, error: 'A role name is required.' };
  }
  if (name.length > ROLE_NAME_MAX) {
    return { valid: false, name, error: `Role name must be ${ROLE_NAME_MAX} characters or fewer.` };
  }
  return { valid: true, name };
}

/**
 * Validate a role before it is saved.
 *
 * ## Why unknown permission strings are dropped rather than rejected
 *
 * `filterValidPermissions` discards anything not in the catalogue. That matters in one
 * direction only: a stale browser tab submitting a permission that has since been
 * renamed would otherwise fail the whole save with an error the owner cannot act on.
 * Dropping it and saving the rest is the behaviour that leaves them in control.
 *
 * The opposite risk — a client submitting a permission it should not have — is handled
 * by `assertCanGrant`, not here.
 */
export function validateRole(input: RoleInput): RoleValidation {
  const errors: Record<string, string> = {};

  const nameCheck = validateRoleName(input.name);
  if (!nameCheck.valid && nameCheck.error !== undefined) {
    errors['name'] = nameCheck.error;
  }

  const permissions = filterValidPermissions(input.permissions);
  if (permissions.length === 0) {
    errors['permissions'] = 'Choose at least one permission. A role with none cannot do anything.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    name: nameCheck.name,
    permissions,
  };
}

/**
 * Can this actor grant these permissions?
 *
 * ## The escalation rule
 *
 * An actor may only grant permissions **it already holds**. Without this, anyone holding
 * `role.manage` could grant themselves `payout.request` and drain the wallet, or grant
 * `business.manage` and take the business — privilege escalation inside a single tenant.
 *
 * A business owner bypasses the check because they already hold everything by definition
 * (`isOwner`). A platform admin bypasses it because they are cross-tenant by design.
 *
 * Returns the offending permissions so the UI can say *which* one was refused rather
 * than a generic failure.
 */
export function permissionsActorCannotGrant(
  actorPermissions: ReadonlySet<Permission>,
  isOwner: boolean,
  requested: readonly Permission[],
): Permission[] {
  if (isOwner) return [];
  return requested.filter((permission) => !actorPermissions.has(permission));
}

export interface RoleSaveContext {
  /** The role about to be saved, or null when creating a new one. */
  readonly roleId: string | null;
  /** Permission sets of every role in this business, including the one being edited. */
  readonly allRoles: readonly { readonly id: string; readonly permissions: readonly Permission[] }[];
  readonly proposed: readonly Permission[];
}

export type RoleSaveCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'orphans_business'; readonly message: string }
  | { readonly ok: false; readonly reason: 'cannot_grant'; readonly permissions: Permission[] };

/**
 * The full set of business rules for saving a role.
 *
 * Combined into one function so the create path and the edit path cannot apply
 * different rules — the same class of divergence that made the landing page bug.
 */
export function checkRoleSave(
  context: RoleSaveContext,
  actor: { readonly permissions: ReadonlySet<Permission>; readonly isOwner: boolean },
): RoleSaveCheck {
  const ungrantable = permissionsActorCannotGrant(actor.permissions, actor.isOwner, context.proposed);
  if (ungrantable.length > 0) {
    return { ok: false, reason: 'cannot_grant', permissions: ungrantable };
  }

  // The other roles, excluding the one being edited (its permissions are being replaced).
  const others = context.allRoles
    .filter((role) => role.id !== context.roleId)
    .map((role) => role.permissions);

  if (wouldOrphanBusiness(context.proposed, others)) {
    return {
      ok: false,
      reason: 'orphans_business',
      message:
        'This would leave no role able to manage the business. Keep “change business details” on at least one role — usually the owner’s.',
    };
  }

  return { ok: true };
}

/**
 * Would deleting this role strand the people who hold it?
 *
 * Deleting a role is refused when staff are still assigned to it, because
 * `business_members.role_id` is `on delete restrict` — the database would refuse anyway,
 * but with an error that says nothing useful. This turns it into a sentence.
 */
export function checkRoleDeletable(
  role: { readonly id: string; readonly permissions: readonly Permission[] },
  allRoles: readonly { readonly id: string; readonly permissions: readonly Permission[] }[],
  memberCount: number,
): { readonly ok: true } | { readonly ok: false; readonly message: string } {
  if (memberCount > 0) {
    return {
      ok: false,
      message: `${memberCount} ${memberCount === 1 ? 'person is' : 'people are'} assigned to this role. Move them to another role first.`,
    };
  }

  const others = allRoles.filter((candidate) => candidate.id !== role.id).map((c) => c.permissions);

  // Deleting a role removes its permissions from the business. If it was the only one
  // holding `business.manage`, deleting it orphans the business.
  if (wouldOrphanBusiness([], others)) {
    return {
      ok: false,
      message:
        'This is the only role that can manage the business. Give that permission to another role first.',
    };
  }

  return { ok: true };
}

/**
 * Copy a role's permissions under a new name.
 *
 * The most common real request is not "start from nothing", it is "like the Kitchen
 * role, but also stock". Requiring 30 checkboxes to express that would mean owners
 * never build custom roles at all.
 */
export function suggestCopyName(originalName: string, existingNames: readonly string[]): string {
  const base = `${originalName} (copy)`;
  if (!existingNames.includes(base)) return base;

  for (let index = 2; index < 100; index += 1) {
    const candidate = `${originalName} (copy ${index})`;
    if (!existingNames.includes(candidate)) return candidate;
  }
  // Unreachable in practice; still better than returning a duplicate that fails on save.
  return `${originalName} (copy ${Date.now().toString(36)})`;
}

// ── Assigning a role to a person (client decision 2026-12-25) ─────────────

/**
 * The sentinel role id the invite form sends when the role does not exist yet
 * (client decision 2026-12-25: creating a role while inviting, e.g. "Bartender").
 *
 * Not a UUID, so it can never collide with a real role id and the server resolves it
 * explicitly before anything is written. Lives here rather than in `lib/invitations.ts`
 * because that module imports `node:crypto` and this value is used by the CLIENT form.
 */
export const NEW_ROLE_OPTION = '__new_role__';

/** Whether the submitted role select means "create a new role first". */
export function wantsNewRole(roleId: string): boolean {
  return roleId === NEW_ROLE_OPTION;
}

/**
 * Can this actor give `targetRole` to somebody — in an invitation or by moving an
 * existing member onto it?
 *
 * The same escalation rule as designing a role: you cannot hand out what you do not
 * hold. Without it, a Manager with `staff.manage` and `role.manage` could invite a
 * fifth "Manager" (or reassign themselves to a role with `payout.request`) and gain a
 * permission the owner never gave them — the exact escalation `checkRoleSave` blocks
 * when *editing* roles. Assignment is a second door into the same room, so it needs
 * the same lock.
 *
 * The owner bypasses it because they already hold everything. A role's permissions
 * that the actor cannot grant are returned so the UI can say which one, rather than
 * a generic refusal.
 */
export function permissionsActorCannotAssign(
  actorPermissions: ReadonlySet<Permission>,
  isOwner: boolean,
  targetRolePermissions: readonly string[],
): Permission[] {
  return permissionsActorCannotGrant(
    actorPermissions,
    isOwner,
    filterValidPermissions(targetRolePermissions),
  );
}

/**
 * What changing someone's role does to their per-person permission overrides.
 *
 * Overrides are stored as the *difference* from the role they were written against.
 * After a role change the base is different, so keeping them would silently mean a
 * new thing: "granted `payment.refund`" picked while they were a Waiter would survive
 * a move to Bartender and stay a grant the owner never chose on the new base.
 * Clearing them means the new role's permissions are exactly what the person gets,
 * and the owner starts clean.
 *
 * Returned as a pure decision so the confirm text and the action cannot disagree
 * about whether overrides were discarded.
 */
export interface RoleChangeEffect {
  /** Overrides that will be deleted because the base role is changing. */
  readonly clearOverrides: boolean;
}

export function roleChangeEffect(
  currentRoleId: string,
  nextRoleId: string,
): RoleChangeEffect {
  return { clearOverrides: currentRoleId !== nextRoleId };
}

