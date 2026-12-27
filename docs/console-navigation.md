# Console navigation, related links, and the client-boundary incident (D24)

Client feedback, 2026-12-27 (second round, after the menu item panel landed):

> "you should have added something like quick access links that link to things needed by
> the menu page because right now in the Add-ons section of the item it shows 'Add-on
> groups are reusable lists of extras ... Edit the options themselves on the Extras page'
> meanwhile there is not easy link to the Extras page in that page so we are still faced
> with same issue i complained earlier. the platform should make things easy for users to
> access things ... and also these updates try to check the other dashboards like the
> staff dashboards too for similar issues so its easy for staffs to use the platform and
> find their way around please, the user experience of the platform needs to be so good
> and easy to navigate / understand"

The complaint was fair. The previous round fixed the *presence* of the controls but not
the *wayfinding*: an item panel could tell the owner about another page without taking
them there, and the console had no way to get from one page to another that was not
"whatever links this page happens to have at the top".

## What was actually wrong

Two distinct problems, one of them bigger than reported:

1. **The copy named screens without linking them.** `item-panel.tsx` said "Edit the
   options themselves on the Extras page" with no link. The same pattern was on
   `/console/stock` ("Add items on the menu screen first"), `/console/variants` ("Add a
   dish on the Menu screen first"), `/console/extras` ("They are created on the menu
   screen"), `/console/stations` ("Invite staff first") and the overview's "ask the owner
   to open Roles and permissions".
2. **There was no desktop navigation at all.** The only primary nav was the phone tab
   bar, which is `display: none` above 40rem. On a wide screen the only navigation was
   the back link plus whatever `<nav>` block that page's author wrote. A waiter on a
   laptop could reach the board and "Take an order" — and nothing else. No Tasks, no
   Console. The one page that lists every destination ("Where to go") is `/console`, and
   `/console` redirects a shift worker straight back to the board, so the map was
   unreachable for exactly the people who needed it.

## 1. One source of truth for the names and the links

`lib/console-links.ts` already answered "may this person open this page?"
(`CONSOLE_LINK_REQUIREMENTS` + `canOpenConsolePage`). It now also answers:

| Export | What it is |
|---|---|
| `CONSOLE_PAGE_LABELS` | One human name per page. So a link says "Add-ons availability" everywhere, not "Extras" on one screen and something else on the next. |
| `CONSOLE_RELATED` | For each page, the 3–5 neighbours a person is likely to need next, ordered by what the work usually needs — not alphabetically. |
| `relatedLinksFor(actor, current)` | The related list for one page, **filtered by `canOpenConsolePage`** and dropping the page you are on. |
| `CONSOLE_PRIMARY_NAV` + `primaryNavFor(actor)` | The few pages reached for all day, ordered by a working day: the queue first, the overview last. |
| `navShortLabel(href)` | The one-word tab label ("Orders", "Take"), because a 360px screen gives each tab about a sixth of the width. The long name stays on the page. |
| `consoleShowsOverview(actor)` | Whether `/console` renders a dashboard for this member or bounces them to the board. |

The filtering is the part that matters: a related link is offered **only if the same
check the target page's own guard uses would pass**. A link a member would 404 on is
worse than no link, because it teaches them the platform is broken. Two unit tests pin
this — one checks that every waiter-visible related link is openable, another that no
related list ever contains its own page.

A special case: `/console` is open to every member, but for anyone without
`report.sales` it redirects straight to the board. So `relatedLinksFor` **substitutes the
member's real home** when the entry is `/console`, and `primaryNavFor` simply omits the
Console tab for a shift worker. A tab that goes nowhere is worse than one fewer tab.

## 2. Two presentations, one list

- `app/console/top-nav.tsx` (new, client) — the desktop header bar. `aria-current="page"`
  plus a gold underline so the current location is not signalled by colour alone; hidden
  below 40rem.
- `app/console/bottom-nav.tsx` (existing, client) — the phone tab bar. It now takes its
  labels from the same `primaryNavFor` list.

Both are hidden while a second factor is pending (`consoleMfaRequired`), because in that
window every other console route redirects to the challenge — navigation there would be
navigation to nowhere.

The header logo now points at `consoleHomeHref(actor)` — the dashboard for a manager,
the board for a waiter — instead of `/console`, which used to bounce half the users
straight back to where they were.

## 3. Every page ends with "Also useful here"

`app/console/related-links.tsx` (new, server component) renders
`<nav aria-label="Related pages">` at the foot of every console page: a real landmark,
visible link text, a visible heading.

At the foot, not beside the title: the top of a console page already carries the back
link and the heading, and on a phone a row of extra links there would push the actual
content below the fold. At the foot it answers "what now?", asked after the work on the
page is done.

Wired into: menu, variants, add-ons, add-ons availability, stock, venue availability,
venues, print QR codes, staff, roles, stations, shifts, checklists, tasks, orders,
reports, wallet, branding, security.

## 4. The dead-end copy became links

| Screen | Before | After |
|---|---|---|
| Item panel → Add-ons | "Edit the options themselves on the Extras page." | Links to **Add-on groups** (build/rename them) and **Add-ons availability** (turn an option off). Also links when the business has none yet. |
| Stock, empty | "Add items on the menu screen first." | Links to Menu, or "Ask the owner..." when the member cannot open it. |
| Variants, empty | "Add a dish on the Menu screen first." | Links to Menu. |
| Add-ons availability, empty | "They are created on the menu screen." | Links to Add-on groups. |
| Stations, no staff | "Invite staff first." | Links to Staff. |
| Tasks, no checklist | "No checklists for today." | Links to Checklists, or "Your manager sets these up." |
| Overview, bare role | "Ask the owner to open **Roles and permissions**" | Links to Roles when the member may open it. |
| Menu, no stations | "contact Village Headmaster" | Links to Stations ("Create a station"). |

Each link is guarded: the empty-state links in client components receive a resolved
`href` (or a boolean) from the server page, computed with `canOpenConsolePage`, because a
hand-written `allows(...)` in a second place is how a link drifts from its page guard.

## 5. The staff board explains its own scope

An empty board is normal for a station worker — the Bar has nothing while the Kitchen
has a queue. But an empty board with no explanation reads as "the platform is broken".
`OrderBoard` now takes a `scopeHint` and the orders page resolves it from the **same
`orderScopeFor`** the loader filters with, so the sentence cannot disagree with what is
on screen. It turns the ids back into names first: a worker does not know their station's
uuid.

> Your board only shows tickets for Bar. Take an order or wait for the next paid order.

## 6. The incident: the deploy that 500'd

The first push of this change broke **every** `/console/*` page:

```
Attempted to call bottomNavIcon() from the server but bottomNavIcon is on the client.
```

`bottomNavIcon` was exported from `bottom-nav.tsx` — a `'use client'` module — and the
console layout is a server component. In Next, **every export of a client module is a
client reference**: the server may render it as a `<Component>` or pass it as a prop, but
it cannot call it. So the layout threw on its first line of real work and every page
under it returned 500.

**Why nothing caught it:** `tsc` was clean, the 873-test unit suite was green, and
`next build` **succeeded** — the error only happens when a request renders the page. The
first anyone knew was the owner reloading the site.

**The fix:** the icon is derived **inside** `ConsoleBottomNav` from the `href`, and the
layout passes data only (`href`, `label`, `badge`). Nothing is exported that the server
might be tempted to call.

**The guard:** `lib/client-boundary.test.ts`. Since the compiler cannot catch this, a
test walks `app/`, parses every named import from a client module, and fails if the
importing file calls one as a function (allowing `<Foo />` and `foo={...}`). It was
verified against the actual broken code before the fix was restored — it reports

```
app\console\layout.tsx calls bottomNavIcon() which is a client export of
app\console\bottom-nav.tsx
```

## 7. Files

New: `app/console/top-nav.tsx`, `app/console/related-links.tsx`,
`lib/client-boundary.test.ts`, this document.
Changed: `lib/console-links.ts` (+ tests), `app/console/layout.tsx`,
`app/console/bottom-nav.tsx`, `app/console/page.tsx`,
`app/console/orders/order-board.tsx`, `app/console/orders/live-order-board.tsx`,
`app/console/orders/page.tsx`, `app/console/menu/item-panel.tsx`,
`app/console/menu/menu-manager.tsx`, `app/console/menu/page.tsx`, and the pages that
gained `<RelatedLinks>` plus the empty-state links listed above.

## 8. Verification

- `tsc --noEmit` clean.
- `npm run test` — **873 passed (53 files)**, including the 8 new console-links tests and
  the client-boundary guard.
- `npm run build` clean.
- Reproduced the 500 locally with a throwaway tenant, read the stack from the server log,
  fixed it, rebuilt, and confirmed `/console`, `/console/menu`, `/console/orders`,
  `/console/stock`, `/console/security` all return **200** with no server errors.
- Production (`https://order.vhm.ng`, throwaway tenant, deleted afterwards):
  - `/console`, `/console/menu`, `/console/orders`, `/console/stock`, `/console/roles`,
    `/console/tasks`, `/console/security` all **200**, no error page, correct `<h1>`.
  - Desktop primary nav renders `Orders · Take · Tasks · Menu · Venues · Console`.
  - `/console/menu` related links: `Variants · Add-on groups · Add-ons availability ·
    Venue availability and pricing · Stock`.
  - An item's Add-ons tab links to `/console/addons` **and** `/console/extras`.
  - Mobile tab bar shows the short labels `Orders · Take · Tasks · Menu · Venues ·
    Console`.
- Throwaway tenants and users cleaned up: `zz-nav-%`, `zz-navfix-%`, `zz-repro-%` all 0;
  0 leftover test users.

## 9. What to take from this

A build that passes is not a deploy that works. The client-boundary rule is not something
`tsc` enforces, and `next build` only type-checks and bundles — a server component calling
a client export is a **runtime** failure that appears on the first request. The guard test
now exists precisely because nothing else would have caught it.
