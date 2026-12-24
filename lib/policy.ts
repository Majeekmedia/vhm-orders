/**
 * Authorisation (FR-004, FR-042, NFR-002).
 *
 * This is the **only** place a permission decision is made. Not middleware, not a
 * page component, not a hidden button. `can()` is called at the top of every
 * protected route handler and server action.
 *
 * Three checks, in this order, and each has a reason:
 *
 * 1. **Tenant** — does the resource belong to the actor's business? A mismatch
 *    returns `not_found`, never `forbidden`. 403 would confirm the record exists,
 *    which leaks information across tenants (AC-002).
 * 2. **Permission** — does the actor's role hold it? Missing → `forbidden`.
 * 3. **Scope** — for a venue-scoped permission, is the resource inside the actor's
 *    assigned venues? Missing → `forbidden`.
 *
 * `Actor` is built server-side from the session and is never constructed from
 * request input. Anything the client sends is a claim to be validated.
 */

import { ALL_PERMISSIONS, REQUIRED_BUSINESS_PERMISSION, type Permission } from './permissions';

/** A resolved, trusted identity. Never built from request input. */
export interface Actor {
  readonly userId: string;
  readonly businessId: string;
  readonly roleId: string;
  readonly permissions: ReadonlySet<Permission>;
  /** Venues this actor is assigned to. Empty means "no venue scope granted". */
  readonly venueIds: ReadonlySet<string>;
  /**
   * Preparation stations this actor works (client decision 2026-12-24). Empty means
   * "no station scope" — a station worker with none sees no orders.
   */
  readonly stationIds: ReadonlySet<string>;
  readonly isOwner: boolean;
  readonly isPlatformAdmin: boolean;
}

/**
 * Outcome of a policy decision.
 *
 * `not_found` and `forbidden` are distinct on purpose. A route handler turns them
 * into 404 and 403 respectively, and the difference is exactly what prevents
 * cross-tenant enumeration.
 */
export type Decision = 'allow' | 'forbidden' | 'not_found';

/** The shape of any tenant-owned record a policy check can be asked about. */
export interface ResourceRef {
  readonly businessId?: string | null;
  readonly venueId?: string | null;
}

export interface CanOptions {
  /**
   * Whether a business-wide role (`isOwner`) bypasses the venue-scope check.
   * True for owners and platform admins; false for venue staff.
   */
  readonly ownerBypassesScope?: boolean;
}

const ALLOW: Decision = 'allow';
const FORBIDDEN: Decision = 'forbidden';
const NOT_FOUND: Decision = 'not_found';

/** Tenant check, isolated so every caller cannot forget it. */
function checkTenant(actor: Actor, resource?: ResourceRef): Decision | null {
  if (resource?.businessId == null) return null; // nothing to compare
  return resource.businessId === actor.businessId ? null : NOT_FOUND;
}

/** Venue-scope check, applied only when the resource carries a venue. */
function checkScope(actor: Actor, resource: ResourceRef | undefined, ownerBypasses: boolean): Decision | null {
  if (resource?.venueId == null) return null;
  if (ownerBypasses && actor.isOwner) return null;
  return actor.venueIds.has(resource.venueId) ? null : FORBIDDEN;
}

/**
 * Can this actor perform this permission against this resource?
 *
 * Pure and synchronous — no database access — so it is cheap to call on every
 * request and exhaustive to unit-test. The caller resolves the actor first.
 */
export function can(
  actor: Actor,
  permission: Permission,
  resource?: ResourceRef,
  options: CanOptions = {},
): Decision {
  // Platform admins are cross-tenant by design, but only for platform actions.
  // They never place orders or edit a business's menu as that business (FR-001).
  if (actor.isPlatformAdmin) return ALLOW;

  const tenant = checkTenant(actor, resource);
  if (tenant !== null) return tenant;

  if (!actor.permissions.has(permission)) return FORBIDDEN;

  const scope = checkScope(actor, resource, options.ownerBypassesScope ?? true);
  if (scope !== null) return scope;

  return ALLOW;
}

/** Convenience for the common "is this allowed at all" question. */
export function allows(
  actor: Actor,
  permission: Permission,
  resource?: ResourceRef,
  options?: CanOptions,
): boolean {
  return can(actor, permission, resource, options) === ALLOW;
}

/**
 * Would saving this role leave the business without an administrator?
 *
 * Called before persisting a role's permission set (FR-041, business rule 12). A
 * business whose roles all lack `business.manage` cannot be administered, and
 * recovering it requires super-admin intervention in the database.
 *
 * @param proposedPermissions the permission set about to be saved for one role
 * @param otherRolePermissionSets permission sets of every *other* role in the business
 */
export function wouldOrphanBusiness(
  proposedPermissions: readonly Permission[],
  otherRolePermissionSets: readonly (readonly Permission[])[],
): boolean {
  if (proposedPermissions.includes(REQUIRED_BUSINESS_PERMISSION)) return false;
  return !otherRolePermissionSets.some((set) => set.includes(REQUIRED_BUSINESS_PERMISSION));
}

/**
 * Build an actor from a database row.
 *
 * Kept here rather than in a query module so that the shape of a trusted identity
 * has exactly one definition. The caller is responsible for having loaded this
 * data with the service client after verifying the session — this function does
 * not verify anything, it only assembles.
 */
export interface ActorRow {
  userId: string;
  businessId: string;
  roleId: string;
  permissions: readonly string[];
  venueIds: readonly string[];
  /** Preparation stations this actor works (client decision 2026-12-24). */
  stationIds?: readonly string[];
  isOwner: boolean;
  isPlatformAdmin: boolean;
}

/**
 * Build a trusted Actor from a verified session.
 *
 * ## The owner rule
 *
 * An **owner holds every permission**, regardless of which role row they happen to sit
 * in. This is not a convenience: it is what makes the system recoverable.
 *
 * Before this rule, an owner's power came only from their role's permission set. Two
 * consequences, both bad:
 *
 *   1. **Locked out of a feature they own.** The `Manager` preset did not include
 *      `role.manage`, so the owner of a business could not open the role editor — the
 *      one screen they need in order to grant themselves back anything.
 *   2. **Able to lock themselves out permanently.** An owner could remove
 *      `business.manage` from their own role. `wouldOrphanBusiness` blocks the last
 *      role losing it *at the moment of saving*, but an owner editing a second role
 *      down to nothing, then their own, arrives at the same dead end by two legal
 *      steps.
 *
 * An owner is not a member with a big role; an owner is the business's root authority.
 * Expressing that as "all permissions, always" removes the entire class of bug where
 * the person who pays for the account cannot administer it.
 *
 * It is also what makes the escalation rule in `lib/roles.ts` coherent: an owner can
 * grant anything because an owner already holds everything.
 *
 * A platform admin gets the same treatment for the same reason — they are cross-tenant
 * by design — and `can()` already short-circuits for them.
 */
export function buildActor(row: ActorRow, isPermission: (v: string) => v is Permission): Actor {
  const rolePermissions = row.permissions.filter(isPermission);

  const permissions =
    row.isOwner || row.isPlatformAdmin
      ? // Every permission the catalogue declares. `isPermission` is the catalogue's own
        // guard, so this cannot introduce a permission that does not exist.
        new Set(ALL_PERMISSIONS)
      : new Set(rolePermissions);

  return {
    userId: row.userId,
    businessId: row.businessId,
    roleId: row.roleId,
    permissions,
    venueIds: new Set(row.venueIds),
    stationIds: new Set(row.stationIds ?? []),
    isOwner: row.isOwner,
    isPlatformAdmin: row.isPlatformAdmin,
  };
}
