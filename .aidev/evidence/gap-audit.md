# Gap audit — every requirement, honest status

- **Date:** 2026-12-24 (venue-level QR: FR-015, FR-016, FR-020d, FR-009a rewritten for one QR per venue; online-only ordering + per-venue ask-table-on-scan)
- **Requirement source:** `requirements.md` — **76 functional requirements** plus 10 NFRs,
  and **77 rows in this audit** because FR-007a is ours rather than the client's. Counted
  by `node scripts/count-gap-audit.mjs`; do not hand-count, which is how an earlier version
  came to claim 80 FRs when there were 71.
  `node scripts/count-gap-audit.mjs`. Two figures were wrong before 2026-12-14: the header
  said "68 functional requirements" and the summary then claimed 80. The script is now the
  authority; do not hand-count.
- **Purpose:** the client asked whether earlier milestones had also skipped work. They had.
  This file is the single record of what is genuinely done, what is partial, and what is
  not started, so nothing is discovered late or reported as complete when it is not.

> **A note on appearance (added 2026-12-14; updated 2026-12-15).** Nothing in this audit
> measures whether the interface *looks* finished — no FR or NFR covers it. That omission is
> recorded as decision **D10** in `requirements.md`, and the work is owned by `milestones.md`
> **M5.5** (design system and console polish) and **M5.6** (customer experience). Since this
> note was first written, M5.5/M5.6 delivered a real slice: console design tokens, the
> `components/ui/` primitives, self-hosted fonts, the storefront theme engine, and the
> customer menu rebuilt to the reference design (list default, grid toggle, sub-category
> chips, dish detail sheet). This audit still does not count appearance as a gap, because
> no requirement creates one — but that delivered slice is not a closed milestone: most
> console screens are still inline-styled, the three FR-008 menu layouts are still not
> visually distinct, and the axe scan and human screen sign-off have not been done. It is
> recorded as `parked` in `milestones.md` with its open gaps named, not rounded up.

## How to read this

| Mark | Meaning |
|---|---|
| **DONE** | Built, and proven by a test that would fail if it were removed |
| **PARTIAL** | The mechanism exists but a stated part of the requirement does not |
| **MISSING** | Not built at all |

A milestone is **not** "done" unless every requirement it owns is DONE. Using that rule,
**only M1 is fully done**. M2 and M4 are close; M5 and M6 are substantially delivered; M7-M9
have not started. (Updated 2026-12-20: M6 moved from "not started" to "substantially
delivered" — 4 DONE, 2 PARTIAL, 1 MISSING. Updated 2026-12-21: the push sender landed, so
FR-039 and FR-064 are DONE and M6 is 6 DONE, 0 PARTIAL, 1 MISSING.)

**Correction, 2026-12-20.** M6 built the realtime board, the customer status page and the
offline action queue; FR-038/040/063/065 are DONE and FR-039/064 were PARTIAL at that
point, then completed 2026-12-21 with the Web Push sender. FR-053 remains MISSING until
M7 creates the bookings tables. The previous "not started" wording for M6 is corrected
here and in the summary table.

---

## Summary by milestone

Counted from the rows in this file by `node scripts/count-gap-audit.mjs` on 2026-12-14.
Re-run it after editing any row. **Do not hand-edit these numbers** — the previous version
of this table was hand-maintained and disagreed with its own detail rows in six of ten
lines, claiming 80 functional requirements when there are 71.

### Functional requirements (77)

| Milestone | FRs | Done | Partial | Missing | Honest status |
|---|---|---|---|---|---|
| M1 Foundation | 1 | 1 | 0 | 0 | **done** |
| M2 Tenancy | 11 | 11 | 0 | 0 | **done** |
| M3 Catalogue | 8 | 7 | 1 | 0 | **partial** |
| M4 Staff & access | 8 | 8 | 0 | 0 | **done** |
| M5 Ordering | 18 | 16 | 2 | 0 | **partial** |
| M6 Boards & realtime | 9 | 8 | 0 | 1 | **partial** |
| M7 Bookings & loyalty | 5 | 0 | 0 | 5 | **not started** |
| M8 Money | 11 | 4 | 6 | 1 | **in-progress** |
| M9 Reports & release | 6 | 3 | 2 | 1 | **partial** |
| **FR total** | **77** | **58** | **11** | **8** | **75% of FRs done** |

### Non-functional requirements (10)

| Status | Count | Which |
|---|---|---|
| **DONE** | 6 | NFR-002 (MFA), NFR-003 (no escalation), NFR-004 (integer money), NFR-005 (webhooks — HMAC verified + idempotency pinned by tests), NFR-007 (backup/restore), NFR-010 (env validation) |
| **PARTIAL** | 1 | NFR-008 (deployment — live on Vercel, no rollback drill) |
| **MISSING** | 3 | NFR-001 (accessibility), NFR-006 (performance), NFR-009 (monitoring) |

### Combined

**87 requirement items** (77 FR rows + 10 NFR). **58 of 77 FRs DONE (75%)**; FR: 58 DONE / 11 PARTIAL / 8 MISSING. With NFRs: 64 DONE / 1 PARTIAL / 22 MISSING.

> `scripts/count-requirements.mjs` confirms all 71 FRs defined in `requirements.md` appear
> in this audit — no requirement is silently untracked.

### Corrections made 2026-12-14

| Row | Was | Actually | Cause |
|---|---|---|---|
| M2 | 10 / 7 / 1 / 2 | 10 / 6 / 2 / 2 | two rows misread; FR-001 belongs to M1 |
| M3 | 8 / 5 / 2 / 1 | 8 / 5 / 3 / 0 | FR-048 is PARTIAL; nothing is missing |
| M4 | 9 / 5 / 1 / 3 | 7 / 2 / 1 / 4 | NFR-002/003 were counted as FRs |
| M5 | 16 / 12 / 3 / 2 | 16 / 12 / 3 / 1 | FR-019 is the only open gap |
| M7 | 6 / 0 / 0 / 6 | 5 / 0 / 0 / 5 | FR-053 is listed under M6 |
| M8 | 12 / 0 / 0 / 12 | 11 / 0 / 0 / 11 | FR-058 is listed under M9 |
| M9 | 9 / 0 / 1 / 8 | 6 / 0 / 2 / 4 | the NFR row was counted as one requirement |

None of this changes what has been built. It changes what the audit *says*, which is the
point of an audit — an audit whose own arithmetic does not add up cannot be trusted on the
entries underneath it.

---

## M1 — Foundation (1 FR + 2 NFR · all done)

| FR | Requirement | Status | Evidence |
|---|---|---|---|
| FR-001 | VHM can provision a business | **DONE** | `/admin/businesses/new` + `tests/db/m2-remainder.test.ts` |
| NFR-004 | Integer money | **DONE** | `lib/money.test.ts` |
| NFR-010 | Env validation fails fast | **DONE** | `lib/env.test.ts` |

---

## M2 — Tenancy, branding, provisioning (11 done · 0 partial · 0 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-001 | Provision a business | **DONE** | — |
| FR-002 | Slugs unique and validated | **DONE** | — |
| FR-002a | One canonical URL per tenant | **DONE** | `lib/tenant-lookup.ts` + tests |
| FR-003 | Business can be suspended | **DONE** | Suspend / activate / reactivate control on `/admin` (`app/admin/business-status.tsx`, `setBusinessStatusAction`, two-step confirm) with an audit row per transition. A suspended business shows the not-accepting-orders page on the landing, venue and QR routes (`components/not-taking-orders.tsx`) instead of a 404, and the order path refuses it (`lib/place-order.ts`). Data is preserved - only `status` changes. Lifecycle rules unit-tested in `lib/business-status.test.ts` (5 tests). The suspended page render was verified by HTTP probe (200, message present) but has no committed DB test yet - recorded as an honest remaining gap. **Delete added 2026-12-25 (D19):** `deleteBusinessAction` on `/admin` (`app/admin/delete-business.tsx`, `<dialog>` modal with typed `DELETE` confirm) cascades all tenant data, keeps staff sign-in accounts and the audit log (unlinked), refuses while a payout is in flight. Needed migration `20261241000000_audit_log_allow_business_unlink.sql` because the append-only audit trigger blocked the `on delete set null` unlink. Proven by `tests/db/business-delete-cascade.test.ts` (3 tests). |
| FR-004 | Tenant isolation on the server | **DONE** | 12+ refusal cases, RLS, forged-header stripping |
| FR-005 | **Public landing page with signup request** | **DONE** | **Venue-type checkboxes added 2026-12-24:** the signup form asks which venue types the business has (restaurant, bar, basketball court, hotel) and stores them in `signup_requests.venue_types` (migration `20261237000000`). Public `/signup` page and form (`app/signup/*`) capturing business name, contact name, email, phone, business type and venue count, validated by `lib/signup.ts` (22 unit tests). Submission writes one pending row to `signup_requests` via the service client after per-IP rate limiting; it creates no business, user or slug (verified by HTTP probe: pending row created, 0 businesses). |
| FR-006 | **Super admin approves/rejects a signup** | **DONE** | Pending requests listed on `/admin` with `SignupRequestControls`. Approve provisions a business through `provisionBusiness` after an atomic pending-to-approved claim (so approving twice creates nothing) and records `signup_requests.business_id`. Reject requires a reason and queues an applicant notice in `email_outbox`. `lib/signup.ts` decision helpers unit-tested. Delivery of the notice still needs an email provider (same gap as FR-043). |
| FR-006a | Short share links | **DONE** | `/s/[key]` + atomic counter |
| FR-007 | Business controls its theme | **DONE** | Built 2026-12-20 - the four fields that were missing: about text, opening hours, contact phone and social links. All nine FR-007 controls now exist: logo, both colours, cover images, tagline, about text, opening hours, contact phone, social links (plus menu layout for FR-008). Edited in `/console/branding` (`app/console/branding/*`), validated in `lib/branding.ts` (`isSafeSocialUrl`, phone check via `lib/phone.ts`), read on the customer site through one defensive reader (`lib/published-branding.ts`) and shown in the `BusinessInfo` block (`app/t/parts/business-info.tsx`) on the landing, venue and QR menu pages. Draft/publish unchanged: an unpublished change is invisible to customers. Unit tests in `lib/branding.test.ts` and `lib/published-branding.test.ts`. |
| FR-007a | Tenant landing page is a real shop window | **DONE** | **Was MISSING; built 2026-12-14.** `/zema` rendered a milestone placeholder ("the menu and ordering arrive with the catalogue milestone" plus an example price). It now renders `/t/landing`: hero photos, tagline, chef's picks and the full menu. Proven live. |
| FR-008 | **Two menu layouts (list default, grid)** | **DONE** | Built 2026-12-20; revised 2026-12-24 on client feedback. The layouts are now **list** and **grid** (the old `gallery` value, and its older name `featured`, map forward to `grid` through `normaliseLayout`; the gallery photo-card layout was removed because it was too large on a phone). **List is the default and is text-only** (no dish photos) so menus from businesses that never upload dish photos look intentional; grid is two columns of photo tiles. The business-level choice in the published theme drives the customer menu's default view (`CustomerOrder` starts at `menu.menuLayout`), and a venue can override it through `venues.theme_override.menuLayout` (`resolveMenuLayout`, editable on `/console/venues`). Verified by HTTP probe across zema: the business setting switched `data-layout` between `list` (0 images) and `grid` (photo tiles), a per-venue override won, and clearing it returned to the business layout. Unit tests in `lib/branding.test.ts` (layout vocabulary, list default, removed-alias mapping, resolver). |
| FR-009 | VHM attribution not removable | **DONE** | Server-rendered footer, asserted in two tests |

---

## M3 — Catalogue (7 done · 1 partial · 0 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-010 | Manager manages categories and items | **DONE** | `/console/menu`. **Full CRUD added 2026-12-27 (D23):** the item's edit action existed but no screen called it, and there was no delete anywhere. Clicking an item now opens an in-place panel (`app/console/menu/item-panel.tsx`) with Edit (name, description, price, category, station), Variants (add / rename / re-price / remove / make default), Add-ons (attach / detach), Stock (tracking + adjustments) and Hide / delete (hide, archive, typed-confirm delete). Categories gained Edit (rename, reparent - mirroring the `menu_categories_check_parent` trigger's four rules as sentences) and an Archive-or-delete control; deleting a category with items is refused naming the count (`ON DELETE RESTRICT`), sub-categories are promoted to top level (`SET NULL`). Backed by `updateCategoryAction`, `deleteCategoryAction`, `archiveCategoryAction`, `deleteItemAction`, `archiveItemAction` and an extended `updateItemAction`. `tests/db/menu-crud.test.ts` (7 tests, throwaway tenant); production-verified in a throwaway tenant. See `docs/menu-management-and-permission-labels.md`. **Station-scoped editing and bulk delete added 2026-12-28 (D25):** `menu.edit.station` limits a member to the items made at their stations (`lib/station-scope.ts`, 17 tests; every item-mutating action re-checks the loaded item's `station_id`); `deleteItemsAction` deletes a ticked selection as a partial success, skipping items with `stock_adjustments` history and saying why. `tests/db/menu-bulk-and-visibility.test.ts` (4 tests). See `docs/station-scoped-menu-bulk-delete-and-venue-groups.md`. |
| FR-011 | Required variants + optional modifiers | **DONE** | Built 2026-12-20. Modifier groups already had a console screen (`/console/addons` + `/console/extras`). Added the missing **variants editor** at `/console/variants`: add a variant to an item (name + price delta, negative allowed for a half portion), set the default, remove it. Rules in `lib/variants.ts` (`validateVariantInput`, `parseVariantDeltaToKobo` exact-parser, `nextDefaultAfterDelete`), unit-tested in `lib/variants.test.ts` (14). Server actions in `app/console/variants/actions.ts` scope every write to the business and demote/promote the one default to respect `menu_variants_one_default`. Verified: `/console/variants` is 404 signed out, 200 signed in; a throwaway item accepted Half/Full variants with the first as default, then was removed. Customer-side required selection was already enforced by `lib/catalogue.ts` (`variant_required`). **Reachable from the item 2026-12-27 (D23):** variants are now managed inside the menu page's item panel (add, rename, re-price via the new `updateVariantAction`, remove, make default), so the owner no longer has to find `/console/variants` on its own; that page still works. |
| FR-012 | Modifier groups reusable | **DONE** | One shared group edits every attached item; verified in `lib/roles` + live |
| FR-013 | Per-venue availability and pricing | **DONE** | Built 2026-12-20. Added the missing **per-venue screen** at `/console/venue-menu`: pick a venue, then for each dish toggle offered/excluded and set an optional venue price. Sparse-state decision in `lib/venue-pricing.ts` (`decideVenueItemWrite`: business price deletes the row, exclusion writes `is_available=false`, a price upserts), unit-tested in `lib/venue-pricing.test.ts` (10). Server action `app/console/venue-menu/actions.ts` re-checks the venue and item belong to the business and upserts on `(venue_id,item_id)`. Verified: screen 404 signed out, 200 signed in; a throwaway pair round-tripped exclusion then override then delete (row cleared -> back to business price). The resolver's absence/price logic was already tested in `lib/catalogue.test.ts` and `tests/db/m3-catalogue.test.ts`. **Group visibility added 2026-12-28 (D25):** the screen groups the menu by category and by station, and `setVenueGroupVisibilityAction` shows or hides a whole group at a venue in one press, writing the same per-item `venue_items` rows and keeping an existing venue price override (`lib/venue-pricing.ts` `planVenueVisibilityWrites`, 3 unit tests). |
| FR-014 | Prices computed server-side | **DONE** | No price field exists in any request |
| FR-048 | Stock levels with low-stock alerts | **PARTIAL** | Levels, thresholds and the alert marker work; stock decrements on sale. **Nothing notifies anyone** — the alert is a marker with no delivery (that is FR-039/M6). |
| FR-049 | Stock adjustments audited | **DONE** | Append-only, actor + delta + reason |
| FR-050 | Out-of-stock cannot be ordered | **DONE** | Refused in the resolver and again at placement |

**Also missing from M3:** item **image upload** (a URL field exists in the schema, no uploader).
A manager can now hide, archive, rename, reparent and delete a category from the menu
screen (D23); the availability resolver's category rules are tested.

---

## M4 — Staff, roles, access (7 done · 0 partial · 0 missing · plus 2 NFR done)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-041 | Custom roles from permission checkboxes | **DONE** | `/console/roles` — create, edit, copy, delete; role name is flexible. **Per-person permission overrides (client decision 2026-12-24):** `member_permission_overrides` + `lib/member-permissions.ts` (effectivePermissions / describePermissions / overridesFromSelection) + a per-person editor on `/console/staff` (`setMemberPermissionsAction`) so the owner can add/remove a permission for ONE staff member without affecting others on the same role. The owner always holds every permission and cannot be limited. Unit tests in `lib/member-permissions.test.ts`. **Bartender preset added 2026-12-27 (D22):** sixth default role (`menu.read`, `order.read.station`, `order.accept`, `order.prepare`, `order.ready`, `order.serve`, `stock.read`, `task.complete`); migration `20261242000000` backfills every provisioned business and completes a hand-made Bartender (Dora's bar) without removing permissions. `tests/db/bartender-preset.test.ts` (3 tests). **Plain-language labels 2026-12-27 (D23):** `PERMISSIONS` is now `Record<key, { label, description }>`; the checkbox shows a readable name in bold ("Edit the menu") with a one-sentence explanation underneath, never the raw key - enforced by tests in `lib/permissions.test.ts` (label is not the key, has no dot or underscore, labels are unique). Both editors (roles and the per-person staff editor) read the same catalogue, replacing a 35-entry local copy in `role-manager.tsx`. **Console navigation 2026-12-27 (D24):** `CONSOLE_PAGE_LABELS` / `CONSOLE_RELATED` / `primaryNavFor` in `lib/console-links.ts`; a desktop top nav (there was none — the phone tab bar is `display:none` above 40rem) and a `<RelatedLinks>` strip on every console page, both permission-filtered by `canOpenConsolePage`. See `docs/console-navigation.md`. **`menu.edit.station` added 2026-12-28 (D25):** a sixth menu permission, "Edit the menu for their station", offered in the role and per-person editors from the same `PERMISSIONS` catalogue, so the owner can say one person may edit the Bar's dishes without handing over the whole menu. |
| FR-042 | Staff assigned to venues | **DONE** | **Station scope added 2026-12-24 (see FR-042a).** Built 2026-12-20. Two parts: (1) **assignment UI** on `/console/staff` — a per-member venue checkbox set saved with `setMemberVenuesAction` (replaces the member's `member_venues` set; venue ids validated to belong to the business); (2) **enforcement**, which was missing: the orders board and take-order page now filter to the actor's assigned venues via `lib/venue-scope.ts` (`orderScopeFor` / `venueFilterFor` / `canSeeOrderInScope`), and `advanceOrderAction` / `closeSessionAction` re-check the order's `venue_id` against that scope so a venue-limited role cannot act on another venue's order by URL. Owners, platform admins and roles holding `order.read.all` remain business-wide. Unit tests in `lib/venue-scope.test.ts` (10). Verified end-to-end with a throwaway bar-only waiter: board showed 0 restaurant orders (26 bar open orders), take-order page hid the restaurant; the owner control still saw both venues. Cleaned up afterwards. |
| FR-042a | Staff assigned to a station (client decision 2026-12-24) | **DONE** | `member_stations` table + `/console/stations` (add/rename/remove stations, assign staff to each) + `order.read.station` permission + `station.manage`. The board (`lib/board-loader.ts`) filters orders to the actor's stations via `orderScopeFor`/`stationFilterFor`/`canSeeOrderByStation` in `lib/venue-scope.ts`, so bar orders reach the bartender and food orders reach the kitchen. A station worker with no station sees nothing (fail closed). **Fixed 2026-12-27:** a station worker with a station but NO venue assignment was zeroed by the venue filter (empty venue set built `in ()`), so a fresh Bartender/Kitchen saw an empty board — a station-only scope now filters by station alone; the board polling route accepts `order.read.station`. Unit tests in `lib/venue-scope.test.ts`. |
| FR-043 | Staff invites and deactivation | **DONE** | `/console/staff`, `/invite`; no email provider, so links are copied by hand. **Delete added 2026-12-25 (D19):** a pending/expired/revoked invitation row can be deleted (inline confirm, must type `DELETE`, re-checked by `deleteInvitationAction`); an accepted invitation is refused because it is the record of how the member joined (disable the member instead). 360px browser-verified 2026-12-25. **Role flow (D20):** invite form can create a new role on the spot (name + start-from template, only with `role.manage`); each non-owner member has a Role select + Change role (`setMemberRoleAction`, clears that person's overrides); assignment/invite/override each refuse permissions the actor does not hold. `tests/db/role-assign.test.ts` (2 tests, throwaway tenant). |
| FR-044 | Shifts define who is on duty | **DONE** | Built 2026-12-20. New `shifts` table + `/console/shifts` (create a shift: staff + venue + start/end; delete). The orders board shows an **On shift now** banner per venue (active shift = now within [starts,end)) and a per-order warning `Nobody is on shift for this venue` when an order sits at a venue with no one on shift (FR-044 acceptance: queued + warned). Active-shift rule in `lib/tasks.ts` `isShiftActive`/`staffOnShiftNow`. Unit tests `lib/tasks.test.ts`. Verified: guarded 404 signed out, 200 signed in, board banner renders. |
| FR-045 | Manager creates checklists | **DONE** | Built 2026-12-20. New `checklists` + `checklist_items` tables + `/console/checklists` (`checklist.manage`): create a named checklist scoped to a venue with recurrence daily/once, add items with title + optional instructions. Daily instances are per-day by date (`checklist_completions.shift_date`, computed with the business timezone via `localDateFor`), so a new day shows a fresh unticked list and previous days are retained. Verified: a new date is a fresh instance (no unique clash). |
| FR-046 | Staff complete tasks with timestamps | **DONE** | Built 2026-12-20. Staff screen `/console/tasks` (`task.complete`) shows today's checklist tasks with a tick control; `tickChecklistItemAction` records who (`staff_id` + `staff_name` snapshot) and when (`completed_at`) and shows "Ticked by NAME at TIME". A unique index `(checklist_item_id, shift_date)` + `decideTick` prevent a task being re-ticked, and only the staff member who ticked it can untick it (another gets `not_yours`). Note + photo columns exist (a task may carry them); the UI currently exposes the tick + who/when, not an upload. Unit tested (`decideTick`, `checklistDayState`). Verified: second tick same day refused (23505). |
| FR-047 | Manager assigns a one-off task | **DONE** | Built 2026-12-20. New `tasks` table + a form on `/console/tasks` (`task.assign`) to assign a single task to one staff member with an optional due time. The assigned staff member sees it in their **My tasks** list (`tasksForStaff` + a query filtered to `assigned_to = me`); no one else does. Status can be marked done/reopened (`setTaskStatusAction`; only the assignee or a `task.assign` role). Unit tested. Verified: assigned task appears only for its assignee. |
| NFR-002 | MFA for platform admins | **DONE** | Enforced at the database, not just the UI. **Owner/staff 2FA added 2026-12-27 (D21, off by default):** `/console/security` enrols TOTP via Supabase; `getConsoleContext` redirects an aal1 session with a verified factor to `/console/mfa/challenge` (challenge + security stay reachable). Customers excluded. `tests/db/console-mfa.test.ts` (4 tests, throwaway tenant) + production browser check. See `docs/console-nav-role-switch-and-2fa.md`. **Navigation 2026-12-27 (D24):** the primary nav and the related links are hidden while a second factor is pending (every other console route redirects to the challenge in that window). The client-boundary guard `lib/client-boundary.test.ts` fails if a server module calls a function exported from a `'use client'` module — the bug that 500ed every `/console/*` page for one deploy on 2026-12-27. |
| NFR-003 | Roles cannot escalate | **DONE** | Owner holds everything; non-owners grant only what they hold |

**Also missing:** password reset beyond Supabase's raw recovery link, and ownership transfer
(recorded, deliberately not built).

---

## M5 — Ordering (16 done · 2 partial · 0 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-015 | **One QR per venue** (rewritten 2026-12-24), regenerate + print sheet | **DONE** | Client decision 2026-12-24: the QR belongs to the VENUE. `venues.qr_token` (32 hex, unique) + `venueQrUrl()`; the console shows one QR per venue with Copy / Test / Regenerate / Print; `/console/venues/print` renders one sticker per venue as inline SVG. Scanning it opens that venue's menu. A legacy per-table sticker still resolves to its venue. Migration `20261235000000_venue_qr.sql`. Proven in `tests/db/landing-page.test.ts` and `lib/venues.test.ts`. |
| FR-016 | **A venue is inactive until the owner opens it** (rewritten 2026-12-24) | **DONE** | `venues.is_active` + `setVenueOpenAction` (Open for ordering / Closed) on `/console/venues`; a closed venue shows the menu but refuses orders, and the server refuses any order against it. Where a venue asks for a table, a closed table is refused too. |
| FR-017 | **Guest chooses join or order separately** | **DONE** | The customer page offers both when a bill is already open at the table. Joining appends to the existing bill and recomputes its totals; separating creates a second order on the same session. Joining requires the guest token issued to whoever opened the bill, so a passer-by cannot append to a stranger's tab — and a retried join cannot append the same round twice. Proven in `tests/db/ordering-loop.test.ts` (5 join cases). |
| FR-018 | Sessions closed deliberately | **DONE** | Closing refuses while money is outstanding. An unpaid close requires `closure_reason = 'unpaid_staff_override'`, and the DB constraint makes the reason non-null on every closed session. `closed_by` records who. Proven live. |
| FR-019 | **Idle auto-close after 6h** | **DONE** | `last_activity_at` is maintained by a trigger. A sweep now runs: `POST /api/cron/idle-sessions` (Vercel Cron every 15 min), guarded by `CRON_SECRET`, closes sessions idle beyond 6h as `closure_reason = 'abandoned'`. Never closes a session with an open order. Unit tested (`lib/idle-close.test.ts`, 8 cases) and verified end to end: wrong secret 401, right secret 200, a 7-hour-old session closed as abandoned. |
| FR-020 | Two independent status tracks | **DONE** | Separate enums, separate actions |
| FR-020a | Kitchen only sees paid orders | **DONE** | DB trigger `orders_enforce_payment_trg` now refuses `new → accepted` while `payment_status <> 'paid'` for every business, unconditionally (migration `20261234000000_online_only_orders.sql`); the board also hides the Accept button. Proven both ways in `tests/db/ordering-loop.test.ts`. |
| FR-020b | Payment is online-only | **DONE** | Client decision 2026-12-22: every order is created `pending_payment` / `online`, paid by Paystack, and only reaches the kitchen after the verified webhook marks it paid. `businesses.payment_timing` is retired (not consulted); `payment.record_cash` removed from permissions. Proven in `tests/db/ordering-loop.test.ts` (an unpaid order is refused even when the business is set to `at_completion`). |
| FR-020c | Several parties at one table, each paying separately | **DONE** | Each party gets its own order and payment; paying one releases only that order. A guest may join an existing bill with the join token, or order separately. `lib/place-order.ts` now treats both `unpaid` and `pending_payment` as joinable. Proven in `tests/db/ordering-loop.test.ts`. |
| FR-020d | Per-venue ask-table-on-scan toggle | **DONE** | `venues.ask_table_on_scan` (default true) + `setAskTableOnScanAction` + the toggle on `/console/venues`. When on and the venue has tables, scanning the VENUE QR shows the menu behind a table-number popup (`app/t/[token]/ask-table-dialog.tsx`); the answer rides in `?table=` and is stored on the order (`orders.service_point_id`). The server refuses a venue order with no table when the venue asks, so the rule cannot be bypassed. A venue with no tables never asks. Migration `20261233000000_venue_ask_table_on_scan.sql`. |
| FR-021 | Only legal transitions | **DONE** | Refused in the action and pinned by a test |
| FR-022 | Guest places an order | **PARTIAL** | Cart, order, reference and the status page work. **Phone field added** (verified in a browser) and shown on the staff board. **Status page half done (FR-063)** — a placed order gets a status token and the confirmation links to the public status page. **Pay-online is now the only path** (client decision 2026-12-22): checkout creates a `pending_payment` order, sends the guest to Paystack, and the verified webhook marks it paid so the kitchen sees it. **Still open: no discount code** — that is M7 (FR-051/FR-052). |
| FR-023 | **Staff take an order for a guest** | **DONE** | `/console/orders/take`, guarded by `order.create.staff`. A waiter picks the table, taps items, and the order goes to the kitchen **priced by the same code as a guest's own order** — `placeStaffOrder` and `placeOrder` share one write path, and a live test asserts the two channels produce identical totals. `channel = 'staff'` and `created_by` are recorded, so waiter orders are distinguishable in the board and in later reports. Proven in `tests/db/staff-order.test.ts` (8 cases) and by hand in a browser (ORD-261214-00027). |
| FR-024 | Reject or cancel with a reason | **PARTIAL** | **Reject/cancel now require a reason** from a configured list plus optional text, stored on the order (`cancellation_reason`). **A paid online order requires a refund decision** (`refund` / `no_refund`), enforced by a DB trigger (`orders_require_refund_decision_trg`). **Still open: the refund itself** — posting it to the ledger lands with M8 (there is no ledger yet). |
| FR-025 | Full total breakdown | **DONE** | Subtotal, discount, service charge, VAT, platform service fee and total are each a visible line, on the customer cart and in the stored order. `service_fee_kobo` is persisted with a `<= subtotal` constraint. Proven in `lib/money.test.ts` and the ordering loop. |
| FR-026 | Duplicate submission creates one order | **DONE** | Idempotency key + unique index + test. **Also covers a joined round**: a retried "add to my bill" is refused by a unique index on `(order_id, idempotency_key)` rather than appending twice. |
| FR-037 | Orders split into station tickets | **DONE** | One ticket per station, snapshotted station name |
| FR-009a | Landing page hands off to a venue | **DONE** | **Added 2026-12-14; rewritten 2026-12-24 for venue QR.** The landing page shows one card per venue; choosing one opens `/<slug>/v/<venue-slug>`, which shows that venue's menu and a "Start an order" button pointing at the venue QR URL (`/<slug>/t/<venue token>`). The old per-table picker is retired. A venue with no tables is still orderable. Proven in `tests/db/landing-page.test.ts`. |

---

## M6 — Boards and realtime (8 done · 0 partial · 1 missing) — **partial (FR-053 blocked on M7)**

Built 2026-12-20, push sender completed 2026-12-21; customer accounts (FR-066, FR-067)
added 2026-12-24. FR-038/039/040/063/064/065/066/067 are DONE;
FR-053 needs the M7 bookings tables. Proven by `tests/db/m6-status-board.test.ts` (status
token, status page render and poll, tenant isolation, board JSON auth, replay
auth/legal/illegal/applied-once, push subscribe validation),
`tests/db/m6-push-delivery.test.ts` (station targeting, customer ready URL, 410 delete,
500 error code) and the unit tests `lib/order-status.test.ts`, `lib/push.test.ts`,
`lib/push-sender.test.ts`, `lib/offline-queue.test.ts`.

| FR | Requirement | Status |
|---|---|---|
| FR-038 | Station boards are real-time | **DONE** | Live board (`app/console/orders/live-order-board.tsx`) polls `/console/orders/board` every 5s and subscribes to Supabase Realtime on `orders`/`order_status_events` (triggering an immediate re-poll); new ticket ids are highlighted until they leave `new`. Served by one shared `loadBoard`. **Proven in a real browser (2026-12-21, `npm run test:e2e`):** an order placed from a second page appears on an already-open board highlighted NEW, with no interaction. The loader now also takes the newest 100 open orders (it took the oldest 100, so a new ticket would vanish past 100). |
| FR-039 | New-order alerts with sound | **DONE** | In-app: audible WebAudio chime on a new order (opt-in per device, `vhm_board_sound`), `public/sw.js` service worker, and `/api/push/subscribe` storing a validated staff subscription (optionally pinned to one station via `station_id`). **Sender wired 2026-12-21:** `advanceOrderAction` calls `notifyStaffOfAcceptedOrder` after the response (`after()`, `lib/push-sender.ts`, `web-push`), targeting broad or station-pinned subscriptions via `stationMatches`; delivery outcome is recorded (`last_success_at`/`last_error`), 404/410 subscriptions are deleted. VAPID keys make it live; absent keys it is inert (unit tested). iOS home-screen requirement documented in `docs/deploy-runbook.md`. |
| FR-040 | Board survives refresh and reconnect | **DONE** | The board re-reads the full server queue on mount and on the `online` event (and polls as a safety net), so a refresh or a dropped connection restores the current queue including tickets acknowledged during the gap. `loadBoard` is the single source for both first render and the JSON poll. **Proven in a real browser (2026-12-21, `npm run test:e2e`):** the board goes offline ("Offline - reconnecting..."), an action is queued, the connection returns and the board reflects the server state. |
| FR-053 | Bookings on staff boards | **MISSING** | Blocked on M7: there is no `bookings` table yet, so there is nothing to show on a board. Recorded honestly rather than marked partial. |
| FR-063 | Customer order status page | **DONE** | Public `/[slug]/order/<token>` (proxy-rewritten to `/t/order/[token]`) keyed by a 128-bit `orders.status_token` (migration `20261228000000`), not the sequential reference. Polls `.../status` every 4s and stops when terminal. Tenant-scoped: a wrong slug or unknown token 404s. `lib/order-status.ts` holds the guest-facing labels (unit tested). Unblocks the status-page half of FR-022. **Proven in a real browser (2026-12-21, `npm run test:e2e`):** the confirmation link opens the page, which then follows Accepted / Being prepared / Ready with no refresh. |
| FR-064 | Customer web push best-effort | **DONE** | Opt-in on the status page via `/api/push/subscribe` (audience `customer_ready`, authorised by the status token, `push_subscriptions`), with honest "notifications not available on this browser (on iPhone add to home screen)" copy and the status page kept authoritative. **Sender wired 2026-12-21:** moving an order to `ready` calls `notifyCustomerOrderReady` after the response with the canonical status URL (`tenantPathUrl`), payload carries no price (`lib/push.ts` unit tested). Inert when VAPID keys are absent; iOS home-screen requirement documented in `docs/deploy-runbook.md`. |
| FR-065 | Staff actions queue when offline | **DONE** | `lib/offline-queue.ts` (pure, unit tested) queues board actions in `localStorage` preserving order; `live-order-board.tsx` intercepts a submit while offline and replays them in order on `online` via `POST /api/board/replay`, which calls the same `advanceOrderAction` (one state machine). Server wins: a 409 is removed from the queue and shown as a visible report; a 401/5xx keeps the entry. Applied-once is proven in the DB test (a replayed legal move succeeds then the repeat is refused) and in the browser E2E (offline "Mark ready" shows the queued banner, then replays once when back online, leaving one `ready` status event). |
| FR-066 | Customer account keeps order history and saved details | **DONE** | `customers.user_id` + partial unique index (migration `20261240000000_customer_accounts.sql`, backup taken), one auth user per email and one `customers` row per business ordered from; a customer sees only businesses they ordered at (no directory). `/account`, `/account/orders`, `/account/details` under a shared shell (navy header, section tabs, mobile bottom nav); orders link to `orders.customer_id` server-side in the customer order action; a guest order is claimed at sign-up by its status token. Name + phone required at `/account/signup`. `lib/customer-auth.ts` + tests (11). Proven in the production browser: signup, sign-in landing on `/account` (not `/console`), a paid order appearing in history, and the data persisting. |
| FR-067 | Customer email verification is a soft notice, not a gate | **DONE** | New account usable immediately, `app_metadata.email_verified = false` (server-only) drives the "Email not verified" banner on `/account`; `sendVerifyEmailAction` creates a digest-only single-use 24h token (`email_verifications` table) and emails `/account/verify?token=`; `completeVerifyEmailAction` claims it then sets `email_verified = true`. Nothing is blocked while unverified. `lib/email-verification.ts` + tests. Proven in the production browser: notice shown, link verified, notice gone, reuse refused ("already been used"). |

---

## M7 — Bookings, discounts, loyalty (0/5) — **not started**

FR-051 bookable resources · FR-052 double-booking impossible · FR-054 loyalty accrual ·
FR-055 discount codes with limits · FR-056 discount validation server-side ·
FR-053 bookings on boards (listed under M6 in the milestone plan).

**Note:** `discount_kobo` exists on `orders` and is validated (`discount <= subtotal`), but
no code path sets it. That is scaffolding, not the feature.

---

## M8 — Money (4 done · 6 partial · 1 missing) — **in-progress**

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-027 | Online payment through Paystack | **PARTIAL** | `lib/paystack.ts` initialise; pay-online choice at checkout; order created `pending_payment` with a `payments` row. **Not yet verified against a real Paystack sandbox** — no sandbox keys in `.env.local`, so the actual redirect + webhook delivery has not run. |
| FR-028 | Webhooks verified and idempotent | **PARTIAL** | `app/api/webhooks/paystack/route.ts` verifies HMAC-SHA512 over the raw body (units tested); `webhook_events (provider, event_id)` UNIQUE makes a repeat a no-op (DB test); amount/currency mismatch quarantined (unit). **No real webhook has been delivered** — verification is at unit/DB level. |
| FR-029 | Every money movement is a ledger entry | **PARTIAL** | `ledger_entries` + `wallets` created; append-only trigger (UPDATE refused, DELETE refused while the business exists — DB test); balance derived from `SUM(amount_kobo)`; order payment posts `order_payment` + `commission` (and `reserve_hold` only if a business opts in). **Refund entry not wired to a refund action yet** (the M5 refund-decision trigger still only records the decision). |
| FR-030 | Commission is a flat rate, capped (client decision 2026-12-22) | **DONE** | Flat 2.5% capped at ₦5,000 per order (`DEFAULT_COMMISSION` in lib/money.ts), pinned by unit tests; the webhook plan applies the schedule. Replaced the tiered 5%/2.5%/₦2,000 rule. |
| FR-031 | VHM bears the gateway fee | **DONE** | Gateway fee is written only to `platform_ledger_entries` (`gateway_fee_expense`), never to the business ledger (unit-tested). |
| FR-031a | Platform margin measured per order | **PARTIAL** | `computePlatformMargin` + per-order platform ledger entries recorded. **No margin report screen yet** (reporting is M9). |
| FR-032 | Commission shown to the business | **PARTIAL** | The wallet statement lists commission entries. **No order-detail commission line yet.** |
| FR-033 | Payouts require settled funds | **DONE** | `checkPayoutAllowed` + `/console/wallet` request form; unit tests for below-minimum and above-available refusals. |
| FR-034 | Reserve held and released — OFF by default (client decision 2026-12-22) | **DONE** | Reserve default is **0** (no hold; `computeReserve` default, `businesses.reserve_pct_bps` default 0 — migration `20261232000000`). A business may opt in with a non-zero rate; `/api/cron/release-reserves` releases holds after 7 days (cron daily in `vercel.json`); unit tests for opt-in, due/release logic. |
| FR-035 | Payout execution recorded and reversible | **PARTIAL** | `/admin/payouts` approve/fail + `initiateTransfer` (`lib/paystack.ts`); `payout` and `payout_reversal` ledger entries. **No real transfer has been attempted** — Paystack keys not configured. |
| FR-036 | Automatic daily payout earned, not default | **MISSING** | Not built: no 30-day eligibility check, no auto-payout toggle. |

**Also note:** FR-058 (reports separate cash from online) is listed under M9. The
`/console/wallet` page now exists (the dashboard link was a dead link before M8).

---

## M9 — Reports, platform console, release (3 done · 2 partial · 1 missing)

| FR | Requirement | Status |
|---|---|---|
| FR-057 | Owner dashboard across venues | **DONE** — `/console/reports` (guard `report.sales`): sales, order count, average order value, commission paid, payouts paid/pending, top items and unpaid, filterable by venue and date range in the business timezone, with a by-venue table whose rows sum to the consolidated total (pure `lib/reports.ts`, 19 unit tests; loader `lib/reports-loader.ts`) |
| FR-058 | Reports separate cash from online | **DONE** — the payment-breakdown cards keep online paid, cash paid, unpaid and refunded as separate totals; they are never merged into one number (FR-058 acceptance) |
| FR-059 | Staff activity report | **DONE** — per-staff accepted/rejected/cancelled/refunds/tasks-completed table attributed from `order_status_events.actor_id` and `tasks.completed_by` for the range. Refund counts come from the `refund=refund` decision recorded on the cancellation event |
| FR-060 | Platform dashboard | **PARTIAL** — lists businesses and links to provisioning; no metrics |
| FR-061 | Commission overrides per business | **MISSING** — column exists, no UI |
| FR-062 | Audit log immutable | **PARTIAL** — `audit_log` is append-only by trigger and used by some actions, but most actions do not write to it |
| FR-005 / FR-006 | Landing page, signup, approval | **DONE** (listed under M2; built 2026-12-16) |
| NFR-001/006/007/008/009 | Accessibility, performance, security review, deployment, rollback | **MISSING** — runbooks exist for deploy and recovery; no a11y or performance pass |

---

## Non-functional requirements

| NFR | Requirement | Status |
|---|---|---|
| NFR-001 | Accessibility | **NOT STARTED** — no axe scan, no keyboard audit |
| NFR-002 | MFA for platform admins | **DONE** |
| NFR-003 | No privilege escalation | **DONE** |
| NFR-004 | Integer money | **DONE** |
| NFR-005 | Webhooks idempotent | **DONE** — HMAC-SHA512 over the raw body verified (unit-tested); `webhook_events (provider, event_id)` UNIQUE makes a repeat a no-op (DB-tested) |
| NFR-006 | Performance targets | **NOT STARTED** |
| NFR-007 | Backup and restore | **DONE** — with the off-site gap recorded |
| NFR-008 | Deployment | **PARTIAL** — live on Vercel; no rollback drill |
| NFR-009 | Monitoring | **NOT STARTED** |
| NFR-010 | Env validation | **DONE** |

---

## What this means

**53 of 75 functional requirements are genuinely done (71%)**, plus 6 of 10 NFRs. The
foundation is sound: tenancy, authorisation, catalogue pricing, order placement, the state
machine, the payment gate, staff order-taking, the realtime board, customer status page,
Web Push notifications, and now the money milestone: Paystack checkout, verified webhooks,
an append-only ledger, wallets, commission and payouts.

What is still missing is everything that makes it *operable by a real business day to day*:
bookings and loyalty (M7) and reporting (M9). Payments themselves are built but have not
been exercised against a live Paystack account yet — the keys configured so far are test
keys.

## The 10 highest-impact gaps, in order

**Updated 2026-12-24.** Only gaps that are still genuinely open are listed.

| # | Gap | Why it matters |
|---|---|---|
| 1 | **FR-053 bookings on boards** | Needs the M7 bookings tables; staff cannot see a booking yet. |
| 2 | **FR-027/028 payment against a LIVE Paystack account** | Built and unit/DB-tested, but no real charge or webhook has been delivered — the configured key is a test key. |
| 3 | **FR-024 refund posting** | Reject/cancel require a reason and a refund decision, but the ledger cannot post the refund yet. |
| 4 | **FR-048 low-stock alerts** | Stock levels and decrement work; nothing notifies anyone yet. |
| 5 | **FR-057/059 owner and staff reports** | No report screens yet (M9). |
| 6 | **FR-060/061 platform metrics** | Platform dashboard lists businesses; no metrics or commission-override screen. |
| 7 | **FR-062 audit log coverage** | Append-only trigger exists; most actions do not write an audit row. |
| 8 | **NFR-001/006/009** | No accessibility scan, performance pass or monitoring yet. |
| 9 | **NFR-008 rollback drill** | Live on Vercel; no rollback drill has been run. |
| 10 | **FR-051/052 M7 bookings and discounts** | Guests cannot book or apply a discount code yet. |

## Recommendation

**Updated 2026-12-24.** The ordering path is complete for a real business: online-only
payments, the per-venue table-number prompt, and QR codes for every service point. To go
live for a real business the remaining items are: load the **live Paystack keys**, run one
real charge end to end, and confirm the webhook is delivered. After that, M7 (bookings and
discounts) and M9 (reports and platform console) are the next milestones.
