/**
 * Which menu items a staff member may edit (client request 2026-12-28, Alex / Blessing).
 *
 * ## The complaint
 *
 * Alex gave Blessing `menu.edit` and assigned her to the Bar. She could then change
 * every dish in the business, including the restaurant's food. He wanted her to fix the
 * bar's drinks and nothing else.
 *
 * ## Why "per venue" would not have been the right shape
 *
 * The menu library belongs to the **business**: a dish has a `station_id` (where it is
 * made) and no `venue_id`. Venues decide *where a dish can be ordered* (`venue_items`),
 * not who may edit it. So the split Alex actually meant by "the bar items" is the
 * **station**: 30 of the 37 dishes are made at the Bar station.
 *
 * ## The rule
 *
 *   - `menu.edit`               -> may edit every item (business-wide). Unchanged.
 *   - `menu.edit.station` only  -> may edit items whose `station_id` is one of
 *                                  `actor.stationIds`. It is the station twin of
 *                                  `order.read.station`: the scope comes from the
 *                                  same `member_stations` assignment the owner already
 *                                  sets, so there is one place to say "Blessing works
 *                                  the Bar".
 *   - neither                   -> may edit nothing.
 *   - owner, or platform admin  -> everything (`menu.edit` is in their full set).
 *
 * A station editor may NOT touch categories and may NOT edit an item that has no
 * station: there is no station to prove it belongs to them, so it fails closed.
 *
 * Pure and synchronous so every branch is a unit test and the UI filter and the server
 * check cannot disagree.
 */

import type { Actor } from './policy';

/** What an actor may edit in the menu catalogue. */
export type MenuEditScope =
  | { readonly kind: 'all' }
  | { readonly kind: 'stations'; readonly stationIds: ReadonlySet<string> }
  | { readonly kind: 'none' };

/**
 * The menu-edit scope for an actor.
 *
 * `menu.edit` is the whole menu. `menu.edit.station` narrows it to the actor's stations.
 * If an actor somehow holds both, the wider grant wins — same rule as
 * `order.read.all` beating `order.read.venue` in `lib/venue-scope.ts`.
 */
export function menuEditScopeFor(actor: Actor): MenuEditScope {
  if (actor.isOwner || actor.isPlatformAdmin) return { kind: 'all' };
  if (actor.permissions.has('menu.edit')) return { kind: 'all' };
  if (actor.permissions.has('menu.edit.station')) {
    return { kind: 'stations', stationIds: actor.stationIds };
  }
  return { kind: 'none' };
}

/** May this actor edit a menu item made at `stationId` (null = no station)? */
export function canEditItemInScope(scope: MenuEditScope, stationId: string | null): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'none') return false;
  // No station means "not provably theirs" — fail closed.
  if (stationId === null) return false;
  return scope.stationIds.has(stationId);
}

/**
 * May this actor edit categories (rename, delete, reorder, hide)?
 *
 * Only a whole-menu editor may. A station editor was given the dishes of one station,
 * not the structure of the menu — deleting a category can remove items belonging to
 * another station via the category tree, and renaming one renames it for everyone.
 */
export function canEditCategories(scope: MenuEditScope): boolean {
  return scope.kind === 'all';
}

/**
 * May this actor change per-venue availability/pricing?
 *
 * Only a whole-menu editor. A venue exclusion operates on the whole business's item
 * list, not on one station's dishes.
 */
export function canEditVenueAvailability(scope: MenuEditScope): boolean {
  return scope.kind === 'all';
}

/** Whether an item id is within this actor's edit scope, given a map of item -> station. */
export function editableItemIds(
  scope: MenuEditScope,
  items: readonly { readonly id: string; readonly stationId: string | null }[],
): string[] {
  return items
    .filter((item) => canEditItemInScope(scope, item.stationId))
    .map((item) => item.id);
}
