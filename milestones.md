# Milestones — VHM Orders

> A milestone is a **vertical slice**: interface + server logic + data + tests.
> Only one milestone may be `in-progress`. A milestone is `done` only when its
> acceptance criteria pass **and** its evidence file exists on disk.

## Status rules — corrected 2026-12-13

An earlier version of this file marked M2, M3 and M4 `done` when each had real gaps. That
was **false completion**, the failure mode the process exists to prevent. The statuses below
now follow one rule and no softer one:

**A milestone is `done` only when every requirement it owns is fully delivered.**

| Status | Means |
|---|---|
| `done` | Every owned requirement fully delivered and proven |
| `in-progress` | The one milestone being worked on now |
| `parked` | Substantially delivered and proven, with named gaps still open; paused while another milestone is active |
| `partial` | Less delivered than not; kept only for milestones where a meaningful slice works |
| `todo` | Not started |

**`parked` is not `done`.** A parked milestone keeps its named gaps in the list below
and none of them are closed. It exists because several milestones genuinely hold a
large, tested slice while another one is the active work — and before this status
was added the only honest choices were to mark them `todo` (which under-reported
the work) or `done` (which was false completion). Neither was true.

Per-requirement detail lives in `.aidev/evidence/gap-audit.md`. That file is the authority
on what is built; this file is the plan. When the two disagree, the audit is right.

Current position: **58 of 77 audit FR rows done (75%)**. Including NFRs: 64 of 87 (74%).
Only M1 is `done`. M9 is now `partial`: FR-057/058/059 (owner reports, payment split,
staff activity) are DONE at `/console/reports`; FR-060/061/062 and the release checklist
remain. M6 is parked: 8 of 9 done, FR-053 missing (blocked on M7 for the bookings
tables). M2, M3, M4, M5, M5.5 and M5.6 are `parked` with named gaps.

> The count comes from `.aidev/evidence/gap-audit.md` and is verifiable by running
> `node scripts/count-gap-audit.mjs`. It has been out of date in this file before.
> **If the two disagree, the audit is right** — update this line when the audit changes,
> never the other way round.

## Rules

1. Write the definition of done **before** starting.
2. If the work depends on an unresolved client decision, stop and ask.
3. Do not begin the next milestone because the previous one produced files.
4. Every `done` milestone must link a file under `.aidev/evidence/`.
5. **A partial milestone stays `in-progress`. Do not round up.**

## Sequence logic

Milestones are ordered so that each one is demonstrable to the client on its own,
and so that money is never handled before tenancy and authorisation are proven.

```
M1 foundation ──▶ M2 tenancy ──▶ M3 catalogue ──▶ M4 staff access ──▶ M5 ordering
                                                                          │
                                    M9 release ◀── M8 payment ◀── M7 board ◀┘
                                                      │
                                            M6 is intentionally AFTER M5
```

**Where the design work sits.** `M5.5` (design system and interface polish) and `M5.6`
(customer-facing experience review) are **not** in that chain, because they close no
functional requirement — they apply the decisions in `design.md` → Visual design to what
is already built. Do them **after M5**, before M6, for one reason: M6 builds more screens
(the station boards, the customer status page), and writing those against primitives that
do not exist yet means writing them twice. M5.5 introduces the primitives; M6 consumes
them.

If they are deferred past M6, that is a legitimate choice — but say so here, because
"we'll polish later" is how a prototype is still a prototype at go-live.

**Hard gate on money.** M8 (payment, ledger, commission) was originally gated
behind a Paystack question that is now **resolved**: VHM holds the licence and the
same model is live on `community.vhm.ng`. The remaining gate is commercial, not
technical — obtain Paystack's written confirmation for the compliance file before
go-live. That does not block building M8.

**Tenant namespace.** Tenants live at `<slug>.order.vhm.ng`. `community.vhm.ng`
already hosts the property platform, so tenants cannot sit directly under `*.vhm.ng`
without permanently reserving first-level names. M2 must reserve `admin`, `www`,
`app`, `api`, `mail`, `billing`, `support`, `status` and `community` regardless.

---

### M1 — Foundation and runtime

- **Status:** done
- **Requirements:** FR-001, NFR-004, NFR-010
- **Files:** `package.json`, `tsconfig.json`, `.nvmrc`, `next.config.ts`,
  `.env.example`, `lib/env.ts`, `lib/money.ts`, `app/api/health/route.ts`,
  `.github/workflows/ci.yml`
- **Deliverable:** Next.js app boots on Node 24, TypeScript strict, Supabase
  client wired, `/api/health` reports runtime and DB connectivity, env validation
  fails fast on a missing variable, CI runs lint + typecheck + unit tests.
- **Tests:** health endpoint 200 with version payload; unit test proves every
  `lib/money.ts` function returns integers (no float drift on 0.1+0.2 style cases);
  build fails when a required env name is absent.
- **Review:** human confirms Node is on 24.x and no secret is committed.
- **Evidence:** .aidev/evidence/M1-verification.md
- **Acceptance:** `npm run build` succeeds, `/api/health` returns 200, and the
  money unit tests pass.
- **Risk:** high — the runtime floor blocks everything.

### M2 — Tenancy, branding and provisioning

- **Status:** done
- **Gaps (see gap-audit.md):** the eleven requirements are all done. The one recorded
  limitation is that there is no **image upload widget** for the logo or photos - the
  editor takes an https URL, which is its own task and not a named requirement gap.
- **Closed 2026-12-16 to 2026-12-20:** FR-003 (suspend/activate control on `/admin`
  with a customer-facing "not taking orders" page), FR-005 (public `/signup` request
  form), FR-006 (super-admin approve/reject with an atomic claim and an outbox notice),
  FR-007 (about text, opening hours, contact phone and social links, rendered on the
  customer site through `BusinessInfo`), and FR-008 (grid / list / gallery at business
  level with an optional per-venue override, rendered on the customer menu and venue page).
- **Delivered:** tenant resolution by host and by path, slug rules, tenancy schema
  with RLS, canonical URLs (FR-002a), short share links (FR-006a), the permission
  layer, the provisioning plan and executor, a live branded storefront, the
  super-admin provisioning **form** at `/admin/businesses/new`, and the branding
  **editor** with draft/publish at `/console/branding` including all three menu
  layouts (FR-008).
- **Delivered later, same milestone:** the provisioning form and branding editor
  were deferred on the grounds that they "need an authenticated owner console, which
  M4 now provides." That was correct: both were built once `/console` existed, and
  both are proven by `tests/db/m2-remainder.test.ts` against a real session.
- **Not built, and said so:** an image upload widget for the logo. The editor takes
  an `https://` URL. Uploading needs storage credentials and a signed-URL flow,
  which is its own task rather than a hidden gap.
- **Requirements:** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007,
  FR-008, FR-009
- **Files:** `middleware.ts`, `lib/tenant.ts`, `lib/tenant-headers.ts`,
  `lib/slug.ts`, `lib/supabase.ts`, `supabase/migrations/*_m2_*.sql`,
  `supabase/verify/m2-checks.sql`, `tests/db/schema.test.ts`,
  `app/(platform)/businesses/**`, `app/(marketing)/**`, `app/(tenant)/**`
- **Tests:** slug rules rejected at both module and database level; host
  resolution refuses suffix-match, nested-label, reserved and malformed hosts;
  forged tenant headers stripped; unknown subdomain 404s with no fallback;
  suspension blocks ordering but retains data; badge present in served HTML
- **Review:** human reviews the tenant-resolution code path and confirms no
  fallback tenant exists anywhere
- **Evidence:** .aidev/evidence/M2-verification.md
- **Deliverable:** Super admin provisions a business; slug resolution via
  middleware; reserved slugs rejected; suspension works; owner signs in and sets
  branding; customer site renders on the subdomain with the "Powered by Village
  Headmaster" badge; three menu layouts selectable.
- **Tests:** slug `admin` rejected; unknown subdomain 404s; suspended business
  blocks ordering but retains data; badge present in served HTML; cross-tenant
  read by id returns 404 with no fields.
- **Review:** human reviews the tenant-resolution code path and confirms no
  fallback tenant exists.
- **Evidence:** .aidev/evidence/M2-verification.md
- **Acceptance:** two businesses exist side by side, each with its own brand and
  subdomain, and neither can see the other.
- **Risk:** high — this is the boundary that is expensive to change later.

### M3 — Catalogue, variants, modifiers, per-venue pricing

- **Status:** parked
- **Files:** `lib/catalogue.ts`, `lib/naira.ts`, `app/console/menu/**`,
  `app/console/stock/**`, `app/console/variants/**`, `app/console/venue-menu/**`, `supabase/migrations/20261213000000_m3_catalogue.sql`,
  `tests/db/m3-catalogue.test.ts`, `lib/catalogue.test.ts`
- **Tests:** both halves of FR-013 against one item (bar price vs restaurant price); a
  required-variant refusal; the zero-stock refusal; five cross-tenant write attempts all
  rejected; the resolver tests in `lib/catalogue.test.ts`.
- **Gaps (see gap-audit.md):** the one remaining gap is **FR-048's low-stock alert is a
  marker with no delivery** (delivery is FR-039, in M6). No item image upload (not a
  named requirement).
- **Closed 2026-12-20:** FR-011's variants editor at `/console/variants` (modifier
  groups already had `/console/addons` + `/console/extras`) and FR-013's per-venue
  availability/pricing screen at `/console/venue-menu`.
- **Requirements:** FR-010, FR-011, FR-012, FR-013, FR-014, FR-048, FR-049, FR-050
- **Delivered:** nine tables with RLS (stations, menu_categories, menu_items,
  menu_variants, modifier_groups, modifiers, item_modifier_groups, venue_items,
  stock_adjustments); five cross-tenant integrity triggers; `lib/catalogue.ts` as the
  single source of truth for availability, line pricing, tax/service charge and stock
  alerts; `lib/naira.ts` for the naira→kobo boundary; the menu console at
  `/console/menu` (categories, items, reorder, hide/show); the stock console at
  `/console/stock` (tracking, signed adjustments, immutable history); station seeding
  wired into provisioning.
- **Proven:** 311 unit + 82 live tests. Includes both halves of FR-013 evaluated
  against one item, the required-variant refusal, the zero-stock refusal, and five
  cross-tenant write attempts that were all rejected.
- **Not built:** the variant and modifier **editor UI** (schema and pricing are
  complete), item **image upload**, the **per-venue pricing UI** (needs the venues
  screen), low-stock **notification delivery** (M6), and stock **decrement on sale**
  (belongs in M5's order transaction so it is atomic).
- **Acceptance status:** FR-011, FR-012, FR-014, FR-049 verified. FR-010, FR-013,
  FR-048, FR-050 verified at the resolver and data level, with the customer-facing
  half **blocked on M5** because their criteria are phrased against an ordering flow
  that does not exist yet. Recorded honestly rather than rounded up.
- **Review:** human reviews money arithmetic and the availability rules.
- **Evidence:** .aidev/evidence/M3-verification.md
- **Risk:** medium.
- **Bug caught by its own tests:** `/console/menu` returned 500 while `npm run build`,
  `tsc` and 311 unit tests all passed. A `'use server'` module may only export async
  functions; it exported a plain constant. Only the live HTTP test caught it.

### M4 — Staff, custom roles, venue scope, tasks

- **Status:** done
- **Gaps (see gap-audit.md):** the requirements are done; the remaining limitation is
  a staff **password reset beyond Supabase's raw recovery link** (not a numbered FR).
- **Closed 2026-12-20:** FR-042 (venue assignments + scope enforcement), FR-044 (shifts
  + on-shift banner/warning on the board), FR-045 (checklists), FR-046 (tick with who
  and when, per-day, untick-own-only) and FR-047 (one-off tasks). New tables in
  `20261227000000_m4_shifts_checklists_tasks.sql`; `lib/tasks.ts` helpers + `lib/tasks.test.ts`;
  screens `/console/shifts`, `/console/checklists`, `/console/tasks`.
- **Requirements:** FR-041, FR-042, FR-043, FR-044, FR-045, FR-046, FR-047,
  NFR-002, NFR-003
- **Files:** `lib/permissions.ts`, `lib/policy.ts`, `lib/auth.ts`,
  `lib/rate-limit.ts`, `lib/mfa.ts`, `lib/console-context.ts`,
  `app/login/**`, `app/admin/**`, `app/console/**`, `proxy.ts`,
  `lib/tasks.ts`, `lib/venue-scope.ts`,
  `supabase/migrations/*_m4_*.sql`, `scripts/create-platform-admin.mjs`,
  `tests/db/auth.test.ts`, `tests/db/console-signed-in.test.ts`
- **Delivered so far:** permission catalogue with five presets; policy layer with
  tenant → permission → venue-scope ordering; session resolution that verifies the
  JWT rather than trusting the cookie; sign-in with rate limiting; platform console
  with an admin guard returning 404 to anonymous visitors; MFA enforced for platform
  admins at the database, not just in the UI; `member_venues` with a cross-tenant
  trigger; **an owner console at `/console`** that resolves the business from the
  member's membership row and validates every business switch against that list.
- **Still to do:** invites and deactivation (FR-043), the role editor UI, shifts
  (FR-044), checklists and assigned tasks (FR-045–FR-047).
- **Proven:** 225 unit + 46 live tests, including a real signed-in session asserting
  that `/console` returns 200 with the member's actual business, and that a forged
  business-switch request changes nothing. See
  `.aidev/evidence/M4-verification.md`.
- **Deliverable:** Custom roles from permission checkboxes with five editable
  presets; invites and deactivation; venue assignment enforced; shifts;
  checklists and assigned tasks with timestamps.
- **Tests:** a waiter scoped to the bar gets 403 on a restaurant route even by
  direct URL; a role cannot be saved with a permission the actor lacks; a business
  cannot be left without `business.manage`; permission × route matrix test.
- **Review:** human signs off the role and permission matrix.
- **Evidence:** .aidev/evidence/M4-verification.md
- **Acceptance:** a bar-only waiter cannot reach restaurant data by URL, and a
  manager can assign a task that the staff member completes with a timestamp.
- **Risk:** high — authorisation is the control that prevents every other breach.

### M5 — Ordering: sessions, orders, state machine

- **Status:** parked (FR-022's pay-online choice is M8, FR-022's discount code is M7)
- **Files:** `lib/place-order.ts`, `lib/orders.ts`, `lib/sessions.ts`, `lib/catalogue.ts`,
  `app/t/[token]/**`, `app/t/landing/**`, `app/t/venue/**`, `app/console/orders/**`,
  `supabase/migrations/*_m5_*.sql`, `tests/db/ordering-loop.test.ts`
- **Gaps (see gap-audit.md — accurate as at 2026-12-15):** two remain, both **partial**
  only because a part belongs to a later milestone: **FR-022** has no discount code (M7),
  no pay-online choice (M8) and no customer status page (FR-063, M6) — its phone field
  landed 2026-12-15; **FR-024** now requires a reason and (for a paid online order) a
  refund decision, but the refund itself cannot post to a ledger until M8 exists.
  **FR-015** (QR regenerate + printable sheet) and **FR-019** (idle auto-close sweep)
  landed 2026-12-15 and are DONE. **Everything else M5 owns is done** — FR-017, FR-018,
  FR-020a/b/c, FR-023, FR-025, FR-026, FR-009a, FR-037 are proven in
  `M5-verification.md`.
- **Delivered:** schema, two-track state machine, server-side pricing and persisted service
  fee, station tickets, idempotency (both the order itself and a joined round), the
  customer cart with join-or-separate and the full breakdown, the staff board with the
  payment gate and unpaid-close reason, staff take-an-order, and the customer/staff pricing
  parity that keeps both channels charging the same money.
- **Requirements:** FR-015, FR-016, FR-017, FR-018, FR-019, FR-020, FR-021,
  FR-022, FR-023, FR-024, FR-025, FR-026, FR-037, FR-009a
- **Deliverable:** QR entry opening a venue's menu (one QR per venue, client decision
  2026-12-24; a venue may ask which table the guest is at); venue open/close; sessions
  with join or separate ordering and idle auto-close; guest and staff-side order
  creation with price snapshots; guarded state machine on two tracks; station
  ticket split; idempotent submission; full total breakdown; the business landing
  page and its venue hand-off (FR-009a).
- **Tests:** ordering on an inactive point is refused (AC-005); duplicate submit
  creates one order; illegal transition rejected; total recomputed server-side when
  the client tampers with a price; a mixed order splits into bar and kitchen
  tickets (AC-006).
- **Review:** human reviews the state machine table and the snapshot fields.
- **Evidence:** .aidev/evidence/M5-verification.md
- **Acceptance:** a guest scans a venue QR, answers the table prompt where the venue
  asks, orders, and the order lands with correct totals and correct station tickets,
  on both a phone and a desktop.
- **Risk:** high — the core of the product.

### M5.5 — Design system and interface polish

- **Status:** parked
- **Files:** `app/globals.css`, `components/ui/**`, `app/layout.tsx`, `app/console/layout.tsx`,
  `app/console/page.tsx`, `lib/storefront-theme.ts`
- **Delivered (2026-12-14 / 2026-12-15):** console design tokens in `app/globals.css`;
  the `components/ui/` primitive set (Button, Field, Card, Badge) and barrel;
  Plus Jakarta Sans self-hosted on the console; the console shell (header, max width,
  skip link, sign-out); the dashboard migrated to the primitives; the storefront font
  pair (Playfair Display SC + Karla) self-hosted in `app/t/layout.tsx`; the customer
  theme engine in `lib/storefront-theme.ts` with cream surfaces, an ink-derived muted
  text colour and a derived chip token, pinned by `tests/unit/storefront-theme.test.ts`.
- **Still open (why this is parked, not done):** most `/console/**` screens still carry
  inline styles rather than primitives; **the three FR-008 menu layouts are still not
  visually distinct**; the axe scan (NFR-006), the p95 TTFB re-measure (NFR-001) and the
  human screen sign-off have not been run. See `.aidev/evidence/M5.5-verification.md`,
  which is still the pre-work placeholder and says NOT STARTED — it under-reports the
  delivered slice above and must be rewritten before the milestone can close.
- **Owner console redesign (2026-12-28, commits `7b47d5d`, `cdc0fc0`):** the Business
  Owner Dashboard (`/console`) only — forest-green/emerald tokens scoped to `.vhm-console`
  (not `:root`, so `/admin` and the customer surfaces are untouched), desktop sidebar +
  compact mobile header with grid drawer + bottom tab bar, real stats only (an unreadable
  metric omits its card), Sign out in the sidebar/drawer. Measured 2026-12-31: 918 unit
  tests, typecheck, build, 24/24 contrast pairs, 14/14 browser checks, no horizontal
  overflow at 360–1440, zero console errors. Record:
  `.aidev/evidence/M5.5-owner-console-redesign-verification.md`. **Admin, Staff and
  Customer dashboards deliberately not started** — awaiting explicit approval.
- **Staff console redesign (2026-12-31):** the screens a shift worker opens — the order
  board, take-an-order and tasks. New `.vhs-*` class layer inside `.vhm-console` (denser
  chrome, 44px touch minimum, unmistakable NEW ticket). Inline styles 168 → 40, hardcoded
  hexes 20 → 0. Two defects fixed on the way: `nobodyOnShift` was never passed to
  `OrderCard` (FR-044 warning unreachable), and an orphan `console-top-links` class.
  Measured 2026-12-31: 918 unit tests, typecheck, build, 38/38 contrast pairs, 6/6 staff
  routes HTTP 200 with no overflow and no console errors, every staff control ≥44px.
  Record: `.aidev/evidence/M5.5-staff-console-redesign-verification.md`. **Admin and
  Customer dashboards still untouched.**
- **Platform admin console redesign (2026-12-31):** `/admin`, `/admin/payouts`,
  `/admin/businesses/new` and the standalone two-factor pages. New `.vha-*` layer in
  `app/admin/admin.css` scoped to `.vhm-admin`; a persistent admin nav (Console · Payouts ·
  New business); `admin-ui.ts` deleted so inline styles fell 168 → 32 and hardcoded hexes
  to 2. Measured 2026-12-31: 918 unit tests, typecheck, build, 63/63 contrast pairs,
  7/7 guard checks (every admin route still 404 for anonymous + a signed-in business
  owner), zero admin styles on the console/staff/storefront, 6/6 route+width combos
  200 with no overflow and no console errors. Also fixed a 1.62:1 disabled-confirm
  button. Record: `.aidev/evidence/M5.5-admin-console-redesign-verification.md`.
  **Customer dashboard still untouched.**- **Customer account area redesign (2026-12-31):** `/account`, `/account/orders`,
  `/account/orders/[id]`, `/account/details` and `/account/guest-orders`. New `.vhu-*`
  layer in `app/account/account.css` scoped to `.vhm-account`, which also mirrors the
  console `--color-*` names so the shared UI kit paints green without editing
  `globals.css`. `account-ui.ts` deleted; inline styles across the 11 changed files
  125 → 34. Measured 2026-12-31: 918 unit tests, typecheck, build, 83/83 contrast pairs,
  6/6 account routes 200 at 390 + 1440 with no overflow and no console errors, every
  control ≥44px. **The white-label storefront was NOT touched** (0 `vhu-*` classes, no
  `.vhm-account` wrapper on `/zema`; its `--sf-gutter` and cream body unchanged), and the
  public auth pages were left on the shared `app/auth-shell.tsx`. Record:
  `.aidev/evidence/M5.5-customer-account-redesign-verification.md`.- **Why this milestone exists.** No functional requirement in `requirements.md` asks for
  appearance, and no NFR covers design quality — so nothing did. The screens were built with
  inline styles and the system font stack, which was the right call while the priority was
  proving the logic. It is now the largest visible gap: the console looks unfinished to a
  client, and each screen carries its own copy of `inputStyle` / `primaryButtonStyle`, so
  spacing and weights already differ subtly between them. The decisions live in
  `design.md` → **Visual design**; this milestone applies them.
- **Not a functional milestone.** It changes no behaviour, adds no requirement ID, and must
  not be used to smuggle feature work. Every existing test must still pass unchanged.
- **Requirements:** none of its own. It *delivers* NFR-006 (accessibility) for the console,
  and the visual half of **FR-008** (the three menu layouts currently render identically).
- **Deliverable:**
  1. A `components/ui/` primitive set — `Button`, `Field`, `Input`, `Select`, `Card`, `Table`,
     `Badge`, `Dialog`, `EmptyState` — replacing the per-screen inline styles.
  2. CSS custom properties (tokens) for the console palette, spacing, radii and type scale,
     exactly as recorded in `design.md`.
  3. `next/font` with **Plus Jakarta Sans** (console/admin) and **Playfair Display SC +
     Karla** (customer menu), self-hosted, `display: swap`.
  4. Every console screen migrated to the primitives: `/console`, `/console/orders`,
     `/console/orders/take`, `/console/menu`, `/console/stock`, `/console/venues`,
     `/console/staff`, `/console/roles`, `/console/branding`, `/console/extras`,
     `/console/addons`.
  5. **The three customer menu layouts made visually distinct** (FR-008) — grid, list and
     gallery. This is the one requirement gap this milestone closes.
  6. Tabular figures on every money column; status shown as word + colour, never colour
     alone; visible focus rings; 44 px minimum tap targets on the menu; reduced-motion
     honoured.
- **Tests:** no new behaviour, so the gate is: **the full existing suite passes unchanged**
  (typecheck, unit, live, build); an **axe scan with no critical violations** at 320 / 768 /
  1440 (NFR-006); a **visual check of every console screen in a browser at three widths**,
  including the **empty state** of each list — a screen is only signed off once its empty
  state has been looked at (L-051); p95 TTFB under 1.5 s on Fast 3G still holds with the
  fonts self-hosted (NFR-001).
- **Review:** **human views every console screen and signs off the look.** This is the one
  milestone whose acceptance is genuinely subjective, and the only honest way to accept it
  is for a person to look at it.
- **Evidence:** `.aidev/evidence/M5.5-verification.md` — must include screenshots of each
  console screen (empty and populated) and the axe output.
- **Acceptance:** the console looks like a finished product rather than a prototype, no
  screen uses an inline `style={{}}` for anything a token covers, the three menu layouts
  look different from one another, and no functional test changed.
- **Risk:** medium — the risk is not technical, it is scope creep and regression. A restyle
  that quietly changes a button's meaning, or that hides a permission check behind a
  prettier component, is the failure to guard against. Keep every `allows(...)` and every
  server-side check exactly where it is.

### M5.6 — Customer-facing experience review

- **Status:** parked
- **Requirements:** none of its own; it styles FR-009a, FR-022 and FR-063.
- **Files:** `app/t/landing/landing-view.tsx`, `app/t/venue/venue-view.tsx`,
  `app/t/[token]/customer-order.tsx`, `app/t/[token]/hero.tsx`,
  `app/t/[token]/featured-row.tsx`, `app/t/parts/icons.tsx`, `lib/menu-tree.ts`
- **Delivered (2026-12-15):** the storefront rebuilt to the reference design — an
  editorial hero with swipe/dots and no autoplay (WCAG 2.2.2), the landing page with a
  venue quick-action row and per-venue featured rails, the venue page, and the customer
  menu with a list view as default, a grid toggle, category and sub-category chips, a
  dish detail sheet, and Chef's picks that opens the detail sheet rather than adding to
  the cart. Sub-categories (one level) built end to end: `menu_categories.parent_id`, a
  validator trigger, `lib/menu-tree.ts` with unit tests, and the console/staff UI.
- **Still open (why this is parked, not done):** there is no
  `.aidev/evidence/M5.6-verification.md` yet; the FR-063 customer status page is not
  built; logo/cover **upload** (still a URL field — an M2 gap) is not built; the axe
  scan and the TTFB/CLS measurements have not been taken. A human has looked at the
  mobile view and approved it; that is not the same as the milestone being done.
- **Why this milestone exists.** M5.5 makes the interface consistent and professional. This
  is the separate, later pass that makes the **customer's** few minutes feel exceptional —
  the photographs, the featured items, the transitions, the "delight" factor. Splitting it
  from M5.5 keeps the polish milestone small and testable, and stops the two being declared
  done together when only one has been finished.
- **Non-ambiguous scope.** Depends on M5.5 primitives being in place; do not start before
  then, or the components will be written twice.
- **Deliverable (indicative, confirm before starting):**
  - Cover image and logo upload (the branding editor currently takes a URL only — M2 gap).
  - Featured items and a popular/new tab row (data already exists: `menu_items.is_featured`,
    `businesses.show_featured`, `show_menu_tabs`).
  - Category imagery and a gallery/index view for the customer menu.
  - Micro-interactions on the cart and basket bar: add-to-cart feedback, count animation.
  - The customer status page (FR-063) styled to match.
- **Tests:** still axe-clean at three widths; still p95 < 1.5 s on Fast 3G with images
  (lazy-loaded, sized); no layout shift from images (explicit width/height).
- **Review:** human looks at it on a real phone and says so.
- **Evidence:** `.aidev/evidence/M5.6-verification.md` with phone screenshots.
- **Acceptance:** a guest's first scan feels like a real restaurant's site, not a form.
- **Risk:** medium — images are the usual cause of a TTFB or CLS regression; measure, do not
  assume.

### M6 — Kitchen and staff boards, realtime, notifications

- **Status:** parked (6 of 7 requirements done; FR-053 needs M7)
- **Requirements:** FR-038, FR-039, FR-040, FR-053, FR-063, FR-064, FR-065
- **Built 2026-12-20:** the live board (`/console/orders` via `LiveOrderBoard`) polls
  `/console/orders/board` every 5s and subscribes to Supabase Realtime; new tickets are
  highlighted; sound is opt-in per device; reconnect re-reads the full queue. The customer
  status page is live at `/[slug]/order/<status_token>` with a 4s poll and a push opt-in.
  Staff offline actions queue in `localStorage` and replay in order through
  `POST /api/board/replay`. Migration `20261228000000` added `orders.status_token`,
  `push_subscriptions` and the realtime publication. Verified by
  `tests/db/m6-status-board.test.ts` (7 cases) plus unit tests.
- **Push sender 2026-12-21:** `lib/push-sender.ts` (`web-push`, `after()`) notifies staff
  station subscribers on `accepted` (station-pinned or business-wide, `stationMatches`) and
  the customer on `ready` with the canonical status URL; the board lets staff pick a station
  for their device. Migration `20261229000000` added `push_subscriptions.station_id` and
  delivery bookkeeping (`last_attempt_at`, `last_success_at`, `last_error`). Verified by
  `tests/db/m6-push-delivery.test.ts` (4 cases) and `lib/push.test.ts` /
  `lib/push-sender.test.ts`. Delivery requires VAPID keys; with them unset the sender is
  inert and the board/status page remain authoritative (FR-064).
- **Not done:** FR-053 cannot be built until M7 creates the bookings tables; the
  real-device network-drop review and the end-to-end browser test are still open. Live
  delivery on a real device needs VAPID keys configured (see `docs/deploy-runbook.md`).
- **Deliverable:** Station boards on tablet and phone; realtime updates with
  polling fallback; push with sound; board survives refresh and reconnect; staff
  write queue with banners; booking calendar for the court; customer live status
  page.
- **Tests:** new ticket appears within 2 s on an open board; board with 4 tickets
  survives a 60 s network drop and resumes; queued action replays once; push
  subscription registered and delivered on Android; iOS shows the documented
  limitation rather than a broken feature.
- **Review:** human tests a real device on a real network and confirms the
  reconnect banner appears.
- **Evidence:** .aidev/evidence/M6-verification.md
- **Acceptance:** staff process a full order from board to served without touching
  the database, and a deliberate network drop does not lose an action.
- **Risk:** medium-high — offline and realtime are where "works on my machine"
  hides.

### M7 — Booking conflicts, discounts, loyalty

- **Status:** todo
- **Requirements:** FR-051, FR-052, FR-054, FR-055, FR-056
- **Deliverable:** Bookable court and room resources with slots and peak pricing;
  database-level double-booking prevention; discount codes with limits; loyalty
  accrual; all validated server-side.
- **Tests:** two concurrent bookings for one slot — exactly one succeeds; an
  expired or exhausted code is rejected; a discount cannot exceed the subtotal;
  loyalty credits once per order and not on refunded orders.
- **Review:** human reviews the pricing rules with the client.
- **Evidence:** .aidev/evidence/M7-verification.md
- **Acceptance:** a court slot cannot be double sold under a concurrent test.
- **Risk:** medium.

### M8 — Money: payment, ledger, commission, wallet, payout

- **Status:** in-progress
- **Started:** 2026-12-22 (definition of done in `.aidev/evidence/M8-verification.md`)
- **Requirements:** FR-027, FR-028, FR-029, FR-030, FR-031, FR-032, FR-033,
  FR-034, FR-035, FR-036, FR-058
- **Reference implementation:** read `C:\Users\HP\Desktop\community.vhm.ng`
  before starting — `apps/web/src/app/api/wallet/withdraw/route.ts`,
  `packages/core/src/wallet.ts` and `packages/core/src/marketplace.ts` already
  implement this exact money model in production. Reuse the tested pure fee
  functions; do not copy the mutable-balance storage pattern (see design.md,
  "Rejected: storing no ledger").
- **Deliverable:** Paystack initialise and signed webhook; idempotent
  reconciliation; append-only ledger; tiered commission with cap; gateway fee as
  its own line; wallet with derived balance; payout with reserve and T+1
  settlement; cash orders recorded with zero commission.
- **Tests:** three identical webhooks credit once (AC-001, NFR-005); an amount
  mismatch quarantines the payment; the ledger sum equals available plus reserve to
  the kobo (AC-004); a cash order produces no commission entry (AC-003); payout
  refused below threshold or with held funds; failed transfer releases the hold.
- **Review:** **human must approve** every change to money logic before merge.
- **Evidence:** .aidev/evidence/M8-verification.md
- **Acceptance:** a sandbox payment produces correct ledger entries, the wallet
  reconciles exactly, and a payout can be executed and traced.
- **Risk:** **highest** — money bugs are unrecoverable trust damage.

### M9 — Reports, platform console, hardening, release

- **Status:** todo
- **Requirements:** FR-005, FR-006, FR-057, FR-059, FR-060, FR-061, FR-062,
  NFR-001, NFR-002, NFR-003, NFR-006, NFR-007, NFR-008, NFR-009
- **Deliverable:** Owner dashboard across venues; staff activity report; platform
  dashboard; commission overrides; immutable audit log; public landing page with
  signup requests and approval; accessibility pass; performance pass; security
  review closed; deployment runbook and rollback.
- **Tests:** full cross-tenant suite with zero leaks; axe scan with no critical
  violations at 320/768/1440; p95 TTFB under 1.5 s on Fast 3G; complete signup →
  approval → provisioning journey (FR-006, AC-007); restore of a database backup
  tested and dated.
- **Review:** **human signs the release checklist and approves.**
- **Evidence:** .aidev/evidence/M9-verification.md,
  `.aidev/evidence/security-review.md`, `.aidev/evidence/release-checklist.md`
- **Acceptance:** a second business is provisioned end to end without touching the
  database, and the live smoke tests pass.
- **Risk:** high — this is where an unclosed security finding becomes a breach.
