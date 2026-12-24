/**
 * Role management (FR-041) — the business owner's own permission design.
 *
 * ## The client's requirement, verbatim
 *
 * > "we cannot fully know the roles some businesses need and some business owners might
 * > decide to limit or give more permissions to a certain staff, so it should be
 * > flexible for the business owner"
 *
 * That is correct, and it is the reason presets must not be a fixed menu. Five presets
 * cover a restaurant; they do not cover a hotel with a night porter, a court with a
 * booking clerk, or a bar with a stock-only supervisor.
 *
 * ## The design this implements
 *
 *   - Every role is a row with a mutable permission set. **Nothing is hardcoded.**
 *   - The five presets are **templates**: they arrive pre-filled because a blank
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
  PERMISSIONS,
  filterValidPermissions,
  isPermission,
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
    permissions: ['menu.read', 'menu.edit'],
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

export function permissionLabel(permission: string): string {
  return isPermission(permission) ? PERMISSIONS[permission] : permission;
}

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

const ROLE_NAME_MAX = 40;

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

  const name = input.name.trim();
  if (name.length === 0) {
    errors['name'] = 'A role name is required.';
  } else if (name.length > ROLE_NAME_MAX) {
    errors['name'] = `Role name must be ${ROLE_NAME_MAX} characters or fewer.`;
  }

  const permissions = filterValidPermissions(input.permissions);
  if (permissions.length === 0) {
    errors['permissions'] = 'Choose at least one permission. A role with none cannot do anything.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    name,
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
