/**
 * Business lifecycle rules (FR-003, FR-001).
 *
 * A business is `pending` until activated, then `active` until suspended, and can be
 * suspended and reactivated without losing anything. These are the rules, kept pure
 * so they are testable in milliseconds and so the console control and the server
 * action cannot disagree about what a status means.
 *
 * ## Why `pending` is never a destination
 *
 * Provisioning creates a business `pending` deliberately: a half-configured business
 * must not take orders. But nothing should ever send a business *back* to pending -
 * there is no "un-provision" step, and a button that did it would strand the owner
 * with a site that cannot be reopened. So `pending` is a starting state only.
 */

export type BusinessStatus = 'pending' | 'active' | 'suspended';

/** The statuses an admin may move a business TO. Never `pending`. */
export type BusinessStatusTarget = 'active' | 'suspended';

/**
 * The one action a given status has, or `null` when no action is offered.
 *
 *   pending   -> activate    (first go-live)
 *   active    -> suspend     (FR-003)
 *   suspended -> reactivate  (FR-003)
 */
export function nextStatusAction(status: BusinessStatus): BusinessStatusTarget | null {
  if (status === 'pending') return 'active';
  if (status === 'active') return 'suspended';
  return 'active';
}

/**
 * Whether moving `from` to `to` is a legal transition.
 *
 * A suspended business is blocked deliberately, so there is no route from `pending`
 * straight to `suspended` (it was never live to suspend) and no route back to
 * `pending` from anything.
 */
export function isAllowedStatusTransition(from: BusinessStatus, to: BusinessStatusTarget): boolean {
  // `pending` is a starting state, never a destination. Checking explicitly (rather
  // than treating "anything that is not suspended" as active) is what makes the rule
  // total: an unknown target is refused instead of silently accepted.
  if (to !== 'active' && to !== 'suspended') return false;
  if (to === 'suspended') return from === 'active';
  return from === 'pending' || from === 'suspended';
}

/**
 * The audit action name for a transition, so the log records what happened in a
 * word rather than a diff of two status strings.
 */
export function statusTransitionAction(from: BusinessStatus, to: BusinessStatusTarget): string {
  if (to === 'suspended') return 'business.suspend';
  if (from === 'pending') return 'business.activate';
  return 'business.reactivate';
}

/**
 * What a customer sees when a business is not serving, as a reason code the page
 * switches on. `null` when the business is active.
 */
export function storefrontBlockReason(status: BusinessStatus): 'pending' | 'suspended' | null {
  if (status === 'active') return null;
  return status === 'pending' ? 'pending' : 'suspended';
}
