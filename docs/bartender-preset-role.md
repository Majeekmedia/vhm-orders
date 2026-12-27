# Bartender preset role

- **Date:** 2026-12-27
- **Asked by:** client — "i need the bartender role to be added to the default roles
  available for any business ... so other business owners can pre select it while it
  doesnt affect alex ... alex only needs to change the role of blessing to the default
  bartender role without him doing all those extra things."

## What was added

A sixth preset role, **Bartender**, in `PRESET_ROLES` (`lib/permissions.ts`), beside
Manager, Waiter, Kitchen, Cashier and Front Desk. Every newly provisioned business gets
it automatically; owners can pick it when inviting a staff member or switching one.

| Permission | Why |
|---|---|
| `menu.read` | See what is on the menu |
| `order.read.station` | **Station scope** (D14) — sees the orders whose tickets route to the station(s) they work, not the whole business |
| `order.accept` | Accept a new order |
| `order.prepare` | Mark items as being prepared |
| `order.ready` | Mark items as ready |
| `order.serve` | Mark items as served |
| `stock.read` | See stock levels |
| `task.complete` | Complete assigned tasks/checklists |

No money permission, matching the rule that bar and kitchen staff never see payments.

## Existing businesses — and Alex's hand-made Bartender

Presets are database **rows**, so changing `PRESET_ROLES` only affects businesses
provisioned afterwards (same reason `20261213600000_m4_manager_role_manage.sql`
exists). Migration `20261242000000_bartender_preset_role.sql` therefore:

1. **Creates the preset** for every provisioned business that has no role named
   "Bartender" (case-insensitive; businesses with no preset roles at all are skipped).
2. **Gives every Bartender role the preset permissions** (additive, `on conflict do
   nothing`, so anything the owner already added is kept).
3. **Marks a hand-made Bartender as the preset.**

Why step 3 exists: Alex had already created a **Bartender** role by hand. A business
can hold only one role per name (`unique (business_id, name)`), so a second Bartender
cannot be inserted for Dora's bar. Instead his existing role is *completed* — the
preset permissions it lacked are added, nothing is removed, and it becomes the default
Bartender — so **he only has to switch Blessing's role to it** (and can edit it
afterwards to suit).

Before → after for Dora's bar's Bartender:

- Before (hand-made, 6): `booking.read`, `menu.read`, `order.prepare`, `order.serve`,
  `service_point.activate`, `stock.read` — no `order.read.*`, so anyone holding it was
  locked out of the console.
- After (10, `is_preset = true`): the 6 above **plus** `order.read.station`,
  `order.accept`, `order.ready`, `task.complete`.

A fresh tenant (zema, browser-test-kitchen) simply has the 8-permission preset.

## The station-scope fix (needed for the preset to actually work)

While wiring this up: a station-scoped worker **with a station but no venue
assignment** had an empty board. The board applies a venue filter as well as the
station filter, and `venueFilterFor` returned `[]` for an empty venue set — which
builds `venue_id in ()`, matching nothing. A station ("Bar", "Kitchen") belongs to the
business, not to a venue, and Dora's bar has **no venues** (just the Bar station
assigned to Blessing).

- `lib/venue-scope.ts`: a `stations` scope with **no venue assignments** is filtered by
  station alone (`venueFilterFor` → `null`, `canSeeOrderInScope` → true). When venues
  *are* also assigned, the venue bound still applies.
- `app/console/orders/board/route.ts`: the live-polling endpoint now accepts
  `order.read.station` (it only allowed `order.read.all` / `order.read.venue`, so
  station-only workers never live-updated).

## Verification (actually run)

- `tsc --noEmit` clean; `npm run build` clean.
- `npm run test` **852 passed** (52 files): `lib/permissions.test.ts` now expects six
  presets, adds a Bartender assertion (station-scoped, bar workflow, no money), and the
  money rule covers Bartender; `lib/venue-scope.test.ts` adds the station-only and
  station+venue cases.
- DB tests: `tests/db/bartender-preset.test.ts` (3 passed — preset exists with the
  documented permissions, demo tenant has it, a hand-made role is completed and keeps
  its own permissions); `tests/db/roles.test.ts` (10 passed, listed presets now include
  Bartender).
- Migration applied with `npm run db:push -- --label bartender-preset-role` (backup
  first). Verified after: Dora's bar's Bartender is `is_preset = true` with 10
  permissions (the original six plus `order.accept`, `order.read.station`,
  `order.ready`, `task.complete`); zema and browser-test-kitchen have the 8-permission
  preset.
- Production browser (throwaway tenant, cleaned up): the invite form lists **Bartender**
  among the defaults; switching a Waiter to Bartender reports "Moved to “Bartender”";
  the switched member signs in and lands on `/console/orders` (heading "Orders", 200),
  not a 404 and not the "no console pages" explanation.

## For Alex (what he does)

Nothing rebuilds or migrates: his Bartender role is already the completed preset.
In **Staff → Blessing's Role → Bartender → Change role**. He can then edit the role's
permissions in **Roles and permissions** whenever he wants.
