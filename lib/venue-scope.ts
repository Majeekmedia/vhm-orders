/**
 * Venue scope for orders and reports (FR-042).
 *
 * FR-042: "A staff member has one or more venue assignments and one role. Their feed
 * and reports are limited to assigned venues unless the role grants business-wide
 * visibility."
 *
 * ## Why this is not just `can(actor, 'order.read.venue', { venueId })`
 *
 * `can` answers "may this actor act on *this one* resource?" — correct for a single
 * order opened by id. A *list* has no single resource: the board query returns many
 * orders, so the page must know, up front, whether the actor is business-wide or
 * limited to a set of venues. That is what `orderScopeFor` answers.
 *
 * ## The rule
 *
 *   - Business-wide: owner, platform admin, or a role holding `order.read.all`.
 *   - Otherwise: the venues the actor is assigned to (`actor.venueIds`). An actor with
 *     no assignment sees nothing — fail closed, not "all".
 *
 * Pure and synchronous so every branch is unit-tested; the caller resolves the actor.
 */

import type { Actor } from './policy';

/** How much of the order book an actor may see. */
export type OrderScope =
  | { readonly kind: 'all' }
  | { readonly kind: 'venues'; readonly venueIds: ReadonlySet<string> };

/**
 * The order-book scope for an actor (FR-042).
 *
 * Owners and platform admins bypass venue scope by design (they administer the whole
 * business). A role that grants `order.read.all` is business-wide for orders even if
 * the person is also assigned to only one venue — the permission is the broader grant.
 */
export function orderScopeFor(actor: Actor): OrderScope {
  if (actor.isPlatformAdmin || actor.isOwner) return { kind: 'all' };
  if (actor.permissions.has('order.read.all')) return { kind: 'all' };
  return { kind: 'venues', venueIds: actor.venueIds };
}

/**
 * May the actor see an order that belongs to `orderVenueId`?
 *
 * A business-wide scope sees every order. A venue-limited scope sees an order only
 * when the order names a venue the actor is assigned to. An order with no venue
 * (`null`) is refused for a venue-limited actor — fail closed, because a missing venue
 * cannot be proved to be in scope.
 */
export function canSeeOrderInScope(scope: OrderScope, orderVenueId: string | null): boolean {
  if (scope.kind === 'all') return true;
  if (orderVenueId === null) return false;
  return scope.venueIds.has(orderVenueId);
}

/**
 * The venue ids a list query should filter on, or `null` for "no filter".
 *
 * Returning `null` rather than an empty set matters: an empty `.in('venue_id', [])`
 * returns zero rows, which is right for an actor with no assignments, while `null`
 * means the query should not add a venue filter at all. The caller turns this into the
 * query, and the distinction is tested.
 */
export function venueFilterFor(scope: OrderScope): readonly string[] | null {
  if (scope.kind === 'all') return null;
  return [...scope.venueIds];
}
