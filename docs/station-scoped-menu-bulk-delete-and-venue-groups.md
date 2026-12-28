# Station-scoped menu editing, bulk delete, and per-venue menu groups (D25)

Three requests from the owner on 2026-12-28, answered together because they touch the
same screen (`/console/menu`) and the same question: *who may change which dish, and
which dishes does a venue show?*

1. "Let the owner set permissions so the same staff member assigned to multiple venues
   gets different rights per venue" (Alex and Blessing: `menu.edit` is business-wide,
   she wanted the Bar menu only).
2. "Add a multi-select bulk delete for the items" (emptying a category meant deleting
   its dishes one at a time).
3. "I would not want a customer scanning the Bar QR code to see the basketball court
   items - let the owner hide items per venue/station, or mix them."

## 1. Permission per station, not per venue

**Decision**: a new permission `menu.edit.station` - "Edit the menu for their station".

Why stations and not venues: a dish is *made at a station* (`menu_items.station_id`);
it is *offered at a venue* (`venue_items`). Permission is about who is allowed to change
the recipe record, so it follows the station. The owner already says "Blessing works the
Bar" once, on the staff screen; the menu permission then follows that assignment and
there is no second place to keep in sync.

Why a separate permission rather than narrowing `menu.edit`: `menu.edit` must keep
meaning "the whole menu". If it silently narrowed for anyone who happens to be assigned
to one station, an owner who intended to grant full menu rights would lose them just by
editing someone's shifts.

Enforcement is in `lib/station-scope.ts` (pure, tested):

| Function | Rule |
|---|---|
| `menuEditScopeFor(actor)` | owner / platform admin / `menu.edit` -> `{kind:'all'}`; `menu.edit.station` with station assignments -> `{kind:'stations', stationIds}`; otherwise `{kind:'none'}` |
| `canEditItemInScope(scope, stationId)` | `all` -> yes; `stations` -> the item's station is in the set; an item with no station -> **no** (fail closed: an unassigned dish belongs to nobody) |
| `canEditCategories(scope)` | only `all` - a station editor may not rename, hide, reorder or delete categories, because that would move another station's dishes |
| `canEditVenueAvailability(scope)` | only `all` |
| `editableItemIds(scope, items)` | the ids the manager may act on, for filtering the list |

Every item-mutating action in `app/console/menu/actions.ts`, `variants/actions.ts` and
`addons/actions.ts` re-checks the loaded item's `station_id` against the scope, so a
station editor cannot reach another station's dish by posting its id. A station editor
also cannot clear an item's station or move it to another station (that would be a way
to claim another station's dish).

The page narrows what it shows (`visibleItemsByCategory`) and says why:

> You can edit the dishes made at **Bar**. Ask the owner if a dish needs to be made at
> another station.

**Rejected**: a per-venue permission matrix (rights x venue). It reads as more flexible
but the data does not support it - there is no venue-level ownership of a dish, only a
station and a per-venue offer. A matrix would need a second, contradictory source of
truth.

## 2. Bulk delete items

`deleteItemsAction` in `app/console/menu/actions.ts`.

- The selection is posted as repeated `itemIds`, de-duplicated and shape-checked.
- Only items of this business are loaded (a foreign id matches nothing).
- A station editor's selection is filtered to their scope instead of failing whole.
- **Partial success is deliberate.** An item with `stock_adjustments` history cannot be
  deleted (append-only trigger, `23001`) and must be archived. Refusing the whole
  selection because one dish is tracked would make the feature useless for the normal
  case, so the action deletes what it can and says what it skipped and why.

The action bar in `menu-manager.tsx`:

- a checkbox per item (`aria-label="Select <name> for bulk actions"`) and a select-all
  per category (with the indeterminate state for a partial selection);
- a sticky bar counting the selection, a confirm step naming the count (the delete has
  no undo), and the result line;
- **selection self-heals**: after the delete the list re-renders without the deleted
  rows, so the selection is derived against the items actually on screen. Without this
  the bar went on counting dishes that no longer existed.

### The false alarm worth recording

The first production probe said the list "did not update after delete". It had: the
probe read `document.body.textContent`, and Next keeps the previous tree in the DOM
(hidden) during a transition. Reading visible text (`innerText`) showed the correct
list. No fix was needed for that; the probe was wrong. What was real was the stale
selection count, fixed above.

## 3. Per-venue visibility for a whole group

The menu library is one list per business, and `venue_items` says which dishes a venue
offers. Until now that was editable only per dish.

`app/console/venue-menu/` now groups the menu for the "Venue availability" screen:

- each category (a group of dishes), and
- each station's dishes (`<Station> dishes`),

and lets the owner show or hide the whole group at the venue with one press
(`setVenueGroupVisibilityAction`, `resolveGroupName`).

Decisions:

- **A group is shown/hidden by writing per-item rows**, not by a new "venue menu" table.
  `venue_items` is already the rule the customer menu reads, so there is no second
  source of truth to keep in step.
- **Existing price overrides survive.** Hiding a group and showing it again keeps the
  venue's own price for a dish; only the visibility changes. Showing removes rows whose
  price is the business price (no redundant rows).
- **Both groupings exist** because both questions are asked: "the Bar venue only sells
  drinks" (category) and "the Bar venue does not sell what the kitchen makes" (station).

What this replaces: the previous "known limit" note in `docs/venue-vs-station.md` said a
venue could only be curated dish by dish.

## 4. Files

New:

- `lib/station-scope.ts`, `lib/station-scope.test.ts` (17 tests).
- `tests/db/menu-bulk-and-visibility.test.ts` (4 tests against the real schema).

Changed:

- `lib/permissions.ts` (`menu.edit.station`, label "Edit the menu for their station"),
  `lib/roles.ts` (menu permission group).
- `lib/venue-pricing.ts` - `planVenueVisibilityWrites` + 3 tests.
- `lib/console-links.ts` - `/console/menu` reachable with either permission.
- `app/console/menu/actions.ts`, `menu-manager.tsx`, `page.tsx`.
- `app/console/variants/actions.ts`, `app/console/addons/actions.ts` - station scope.
- `app/console/venue-menu/page.tsx`, `actions.ts`, `venue-menu-manager.tsx`.
- `docs/venue-vs-station.md` - the "not yet built" paragraph replaced by what shipped.

## 5. Verification (actually run)

- `tsc --noEmit` clean.
- `npm run test` - **918 passed (56 files)**.
- `npm run build` clean (including `scripts/check-client-secrets.mjs`).
- `vitest run --config vitest.db.config.mts tests/db/menu-bulk-and-visibility.test.ts`
  - **4 passed**: batch delete of plain items; a tracked item refused with its history
  (split, the rest deleted); hiding and re-showing a category at a venue keeps the
  venue's price override; hiding a station group affects only that station's dish.
- Production (`https://order.vhm.ng`, throwaway tenant, removed afterwards):
  - bulk selection shows the bar and its count; deleting reports "Deleted 2 items.";
  - after the delete the visible list no longer contains the deleted dishes and the
    bar shows only the result with a Dismiss control (no ghost count);
  - a station-scoped editor sees the Bar-only notice and does not see another
    station's dishes;
  - the venue screen offers Show/Hide for a category group and a station group.
- Throwaway tenants and test users: 0 left.

### The thing to know

Deleting an item that has stock history is refused **by the database** on purpose
(`stock_adjustments` is append-only). Bulk delete reports those as skipped and points at
archive. That is a legal requirement, not a limitation to remove later.
