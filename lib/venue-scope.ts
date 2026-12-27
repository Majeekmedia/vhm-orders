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
  | { readonly kind: 'venues'; readonly venueIds: ReadonlySet<string> }
  | {
      /**
       * Client decision 2026-12-24: a station worker (bartender, cook) sees only the
       * orders that have a ticket for one of their stations. `venueIds` still applies
       * as an outer bound when the actor is also venue-scoped.
       */
      readonly kind: 'stations';
      readonly stationIds: ReadonlySet<string>;
      readonly venueIds: ReadonlySet<string>;
    };

/**
 * The order-book scope for an actor (FR-042, client decision 2026-12-24).
 *
 * Owners and platform admins bypass venue scope by design (they administer the whole
 * business). A role that grants `order.read.all` is business-wide for orders even if
 * the person is also assigned to only one venue — the permission is the broader grant.
 *
 * `order.read.station` is narrower than `order.read.venue`: the actor sees only the
 * orders that carry a ticket for one of their stations. That is what sends bar orders
 * to the bartender and food orders to the kitchen. A station worker with no station
 * assigned sees nothing — fail closed, not "all".
 */
export function orderScopeFor(actor: Actor): OrderScope {
  if (actor.isPlatformAdmin || actor.isOwner) return { kind: 'all' };
  if (actor.permissions.has('order.read.all')) return { kind: 'all' };
  if (actor.permissions.has('order.read.station')) {
    return { kind: 'stations', stationIds: actor.stationIds, venueIds: actor.venueIds };
  }
  return { kind: 'venues', venueIds: actor.venueIds };
}

/**
 * May the actor see an order that belongs to `orderVenueId`?
 *
 * A business-wide scope sees every order. A venue-limited scope sees an order only
 * when the order names a venue the actor is assigned to. An order with no venue
 * (`null`) is refused for a venue-limited actor — fail closed, because a missing venue
 * cannot be proved to be in scope.
 *
 * A station scope also has a venue bound, and it applies only when the actor actually
 * has venue assignments. A station worker with none is scoped by their station alone
 * (stations are business-level, not per venue) — see the note in the function body.
 */
export function canSeeOrderInScope(scope: OrderScope, orderVenueId: string | null): boolean {
  if (scope.kind === 'all') return true;
  /*
   * A station worker with NO venue assignment is scoped by their station alone.
   *
   * The Stations screen assigns a person to a station and nothing else, and a station
   * ("Bar", "Kitchen") belongs to the business, not to one venue. Treating an empty
   * venue set as "no venues" made such a worker's board empty - which is exactly what
   * a freshly assigned Bartender or cook would see (reported 2026-12-27: Dora's bar had
   * a Bar station assigned and no venue at all). When the owner DOES also assign venues,
   * the venue bound still applies on top of the station.
   */
  if (scope.kind === 'stations' && scope.venueIds.size === 0) return true;
  if (orderVenueId === null) return false;
  return scope.venueIds.has(orderVenueId);
}

/**
 * May the actor see an order given the stations its tickets belong to?
 *
 * Only meaningful for a `stations` scope: the order is visible when at least one of its
 * tickets is for a station the actor works. Every other scope already decided by venue.
 */
export function canSeeOrderByStation(
  scope: OrderScope,
  ticketStationIds: readonly (string | null)[],
): boolean {
  if (scope.kind !== 'stations') return true;
  return ticketStationIds.some((id) => id !== null && scope.stationIds.has(id));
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
  /*
   * A station worker with no venue assignment is not venue-limited: the station filter
   * is the whole scope (see `canSeeOrderInScope`). Returning `[]` here would build an
   * `in (venue_id, [])` query that matches nothing, so their board would be empty.
   */
  if (scope.kind === 'stations' && scope.venueIds.size === 0) return null;
  return [...scope.venueIds];
}

/**
 * The station ids a list query should filter on, or `null` for "no station filter".
 *
 * Only a `stations` scope returns a set. An empty set means the actor has no station
 * assigned and should see nothing — the caller must treat that as "no rows", not
 * "no filter".
 */
export function stationFilterFor(scope: OrderScope): readonly string[] | null {
  if (scope.kind !== 'stations') return null;
  return [...scope.stationIds];
}
