# Venue vs Station — and how to set up a compound like Dora's

The owner asked (2026-12-28): *"what makes a venue, what makes a station... I am confused
how the platform is structured, and how staffs are assigned and given permissions."*

The confusion is fair. The platform has two words that sound alike in a restaurant
business, but they are **two different axes**:

| | **Venue** | **Station** |
|---|---|---|
| **What it is** | A place a guest orders at | Where the order is **prepared** |
| **Has** | service points (table / counter / court / room) → the QR codes | nothing below it |
| **Belongs to a venue?** | it **is** one | **no** — `stations` has no `venue_id` |
| **Examples** | Dora's Bar (bar building), Restaurant, Basketball Court | Bar (drinks), Kitchen (food) |
| **Set on** | `/console/venues` | `/console/stations` |
| **Staff link** | `member_venues` — whose orders/reports/tasks they see | `member_stations` — whose tickets reach their board |
| **Referenced by** | orders, sessions, shifts, checklists | `menu_items.station_id`, order lines, station tickets |

The two collide in real life because a business often names both after the same room:
zema has a **Bar venue** *and* a **Bar station**. They are unrelated rows.

## Dora's compound — the recommended setup

Dora's actual place (as Alex described it): one compound with separate structures — a bar
building, a restaurant building, a basketball court, a hotel building (under construction).

**That is ONE business with FOUR venues.** Not one venue with four "stations".

```
Business  "Dora's bar" (the whole compound, one owner login, one wallet, one menu library)
│
├── Venue  "Bar"                kind: bar         service points: Counter 1 ...
├── Venue  "Restaurant"         kind: restaurant  service points: Table 1 ... Table N
├── Venue  "Basketball Court"   kind: court       service points: Court A
└── Venue  "Hotel"              kind: hotel       (when built) service points: Room 101 ...
        ↓ every one of these has its own QR codes and its own open/closed state
│
├── Stations  (shared across the business, NOT inside a venue)
│     ├── Bar            ← drinks made here
│     ├── Kitchen        ← restaurant food made here
│     └── Hotel Kitchen  ← when the hotel opens
│
└── Menu library  (ONE list for the whole business)
      each item → a Station ("this dish is made at the Kitchen")
      each item → optionally excluded from a venue (Venue availability and pricing)
```

### So, directly:

**"Add Dora's bar as one venue and put bar/kitchen/basketball court as stations under
it?"** — **No.** A station is not a building; it is where food/drink is made. A basketball
court makes no food — it must not be a station.

**"Add Dora's lounge as the business, then bar, restaurant and basketball court as
separate venues?"** — **Yes, this is the right model.** One business, several venues.

**Naming, right now:** the business is `doras-bar` ("Dora's bar") and its only venue is
"Dora's lounge" (kind bar). Two ways to tidy that up:

- Keep the business name as the brand (e.g. "Dora's Place" / "Dora's Lounge") and add
  venues **Bar**, **Restaurant**, **Basketball Court**, **Hotel**.
- Or keep `doras-bar` as the business and rename its one existing venue from
  "Dora's lounge" to "Bar", then add the other three venues.

Either works — the name of the business is the landlord/billing unit; the venue names are
what a guest sees when they scan.

## The order to set up

1. **Business** — exists: Dora's bar (one login for Alex).
2. **Stations first** — Bar, Kitchen (they exist already; "Service apartment" was probably
   meant as Hotel Kitchen — rename it when the hotel opens). A station is chosen on every
   menu item, so they must exist first.
3. **Venues** — Bar, Restaurant, Basketball Court (Hotel later). Add each venue's tables /
   counters / court, then print the QR sheet per venue (`/console/venues` → Print QR codes).
4. **Menu** — add categories and items. On each item choose the **Station** that makes it:
   drinks → Bar; food → Kitchen. (An item defaults to its category's default station; you
   can set the station per item.)
5. **Per-venue availability (optional)** — by default every item appears at every venue.
   Use `/console/venue-menu` ("Venue availability and pricing") to exclude the Kitchen's
   food from the Bar venue, or the Bar's drinks from the Restaurant, or to set a
   venue-only price.
6. **Staff** — assign each person to **venues** (where they work) and **stations** (what
   tickets they see), then choose their **role** (what actions they may take).

## How staff are assigned

A staff member has three independent things:

| Setting | Question it answers | Where |
|---|---|---|
| Venue(s) | *Where* do they work? (which orders/reports/tasks are theirs) | Staff → Venues |
| Station(s) | *Which tickets* reach their board? | Staff → Stations (or Stations → Who receives which orders) |
| Role + per-person permissions | *What actions* may they take at all? | Staff → Role / Permissions |

The two scopes only bite with the matching permission:

- `order.read.venue` + venues → their orders board shows their venues' orders.
- `order.read.station` + stations → their board shows only tickets for their stations
  (this is the Bartender/Kitchen pattern).

### Dora's example

- **Alex** — owner. All venues, all stations, all permissions.
- **Blessing** — role **Bartender** (`order.read.station`, `order.accept`,
  `order.prepare`, `order.ready`, `order.serve`, `menu.read`, `stock.read`, `task.complete`).
  - **Venue**: Bar. **Station**: Bar.
  - She sees Bar-station tickets. Her board is drinks only.
- **A restaurant waiter** — role **Waiter** (`order.read.venue`, `order.accept`,
  `order.serve`, `order.create.staff`).
  - **Venue**: Restaurant. No station needed (a waiter takes orders at the table, not
    makes them).
- **A cook** — role **Kitchen** (`order.read.station`, `order.prepare`, `order.ready`).
  - **Station**: Kitchen. Venue optional (Restaurant).

## The permission complaint (station-scoped menu editing)

Alex gave Blessing `menu.edit` and also assigned her to both the Bar and Restaurant
venues — and she could then edit *every* item, including the Restaurant's. That is
because `menu.edit` is business-wide: menu items have a station, not a venue.

Design agreed (2026-12-28) and **built in D25**: a **separate permission**
`menu.edit.station` — "Edit the menu for their station": she can add/edit/hide/delete
only the items whose **station** is Bar. Scope comes from her existing station
assignment, so there is one place the owner says "Blessing works the Bar". Categories
and other stations stay read-only, so a station editor cannot delete or restructure
categories (they cannot move another station's items).

The rule lives in `lib/station-scope.ts` (`menuEditScopeFor`, `canEditItemInScope`,
`canEditCategories`) and every item-mutating action re-checks the loaded item's
`station_id`, so posting another station's item id is refused. See
`docs/station-scoped-menu-bulk-delete-and-venue-groups.md`.

## Hiding a whole group from a venue

The menu library is one list per business, and `venue_items` decides which dishes a
venue offers. The "Venue availability and pricing" screen now lets the owner show or
hide a **whole group** at one venue with a single press, grouped two ways:

- **by category** (e.g. hide the whole Drinks category from the Restaurant venue), and
- **by station** (e.g. keep everything the Bar makes off the Restaurant venue).

Showing or hiding a group writes the same per-item `venue_items` rows, so there is
only one rule the customer menu reads, and an existing per-venue **price override is
kept** when a group is hidden and shown again. A group that a venue has no dishes from
is simply not listed.

So a business can leave the library shared (one list, dishes hidden where they are not
sold) or split it by station (each venue only ever sees what its own station makes).
