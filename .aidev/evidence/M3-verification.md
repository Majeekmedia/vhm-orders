# M3 Verification — Catalogue, variants, modifiers, per-venue pricing, stock

- **Requirement IDs:** FR-010, FR-011, FR-012, FR-013, FR-014, FR-048, FR-049, FR-050
- **Environment:** local, production build (`next start`), live remote database
- **Date:** 2026-12-12

## Tally

```
passed: 393 · failed: 0 · blocked: 0
```

311 unit tests + 82 live database tests. Replaces the M2 tally of 302.

## What was built

| Layer | File | Purpose |
|---|---|---|
| Schema | `supabase/migrations/20261213000000_m3_catalogue.sql` | 9 tables, 5 cross-tenant triggers, RLS, station seeding |
| Pricing | `lib/catalogue.ts` | Availability, line pricing, tax/service charge, low-stock logic |
| Money input | `lib/naira.ts` | Naira ↔ kobo at the human boundary |
| Console | `app/console/menu/**` | Categories, items, ordering, hide/show |
| Console | `app/console/stock/**` | Tracking, adjustments, audit history |

## Results — pricing and availability (unit)

| # | Test | Requirement | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Active untracked item available at base price | FR-014 | base price | base price | passed |
| 2 | Archived item refused, even with stock | FR-010 | refused | refused | passed |
| 3 | Hidden item refused | FR-010 | refused | refused | passed |
| 4 | Hidden category hides its items | FR-010 | `inactive_category` | as expected | passed |
| 5 | Tracked item at zero is out of stock | FR-050 | `out_of_stock` | as expected | passed |
| 6 | Untracked item is never out of stock | FR-048 | available | available | passed |
| 7 | Bar override applies at the bar | FR-013 | override price | 600,000 kobo | passed |
| 8 | **Bar override does not change the restaurant price** | FR-013 | base price at restaurant | base price | passed |
| 9 | Zero override is a real price, not "no override" | FR-013 | 0 kobo | 0 kobo | passed |
| 10 | Null override falls through to base price | FR-013 | base price | base price | passed |
| 11 | Venue exclusion beats item status | FR-013 | `not_offered_at_venue` | as expected | passed |
| 12 | Venue price does not un-sell an out-of-stock item | FR-050 | `out_of_stock` | as expected | passed |

Tests 7 and 8 are the two halves of FR-013's acceptance criterion, evaluated at the
same time against the same item. A data model that stored the override on the item
rather than in a venue join table could not pass both.

## Results — required variants and modifiers (unit)

| # | Test | Requirement | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Chosen variant adds its delta | FR-011 | +70,000 kobo | as expected | passed |
| 2 | **Omitting a variant on a variant item is refused** | FR-011 | `variant_required` | as expected | passed |
| 3 | Unknown variant id refused, not priced at zero | FR-011 | `unknown_variant` | as expected | passed |
| 4 | Variant from another item refused | FR-011 | refused | refused | passed |
| 5 | Variant on a variant-less item refused | FR-011 | `variant_not_applicable` | as expected | passed |
| 6 | Modifier deltas add to unit price | FR-011 | +50,000 kobo | as expected | passed |
| 7 | Modifiers multiply with quantity | FR-011 | (base+delta)×3 | as expected | passed |
| 8 | **Required group skipped is refused server-side** | FR-011 | `required_group_unmet` | as expected | passed |
| 9 | Group maximum exceeded is refused | FR-011 | `group_max_exceeded` | as expected | passed |
| 10 | Same modifier twice does not double the charge | FR-011 | single charge | as expected | passed |
| 11 | Modifier from an unattached group refused | FR-012 | `modifier_not_on_item` | as expected | passed |
| 12 | Inactive modifier refused | FR-011 | `modifier_inactive` | as expected | passed |

### Test 2 — why the server refuses rather than applying the default

An item with variants has one marked `is_default`, which the UI pre-selects. The
server does **not** apply it silently: a request with no variant for a variant item
is refused. Applying an implicit default means charging a customer for a choice they
did not make, and the difference between "Half" and "Full" is money.

## Results — quantity bounds and tampering (unit)

| # | Test | Requirement | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Zero, negative, fractional, NaN quantity refused | FR-014 | `invalid_quantity` | as expected | passed |
| 2 | Quantity above 99 refused | FR-014 | `quantity_too_large` | as expected | passed |
| 3 | **There is no price parameter anywhere in the API** | FR-014 | structurally impossible | impossible | passed |

Test 3 is not a behaviour test. `resolveLinePrice` takes item/variant/modifier **ids**
and reads prices from the catalogue. A caller wanting to submit ₦1 for a ₦5,000 item
has nowhere to put that number. The requirement is satisfied by the shape of the
function rather than by a check that could be forgotten.

## Results — charges, tax and service (unit)

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | No charges configured → total equals subtotal | equal | equal | passed |
| 2 | Service charge applied to discounted subtotal | ₦400 on ₦4,000 | 40,000 kobo | passed |
| 3 | Tax applied to subtotal **plus** service charge | ₦330 on ₦4,400 | 33,000 kobo | passed |
| 4 | Commissionable value excludes tax and service | ₦5,000 | 500,000 kobo | passed |
| 5 | Discount exceeding subtotal is refused, not clamped | throws | threw | passed |
| 6 | Every component is an integer kobo | integer | integer | passed |

Test 4 matters commercially: commission is charged on goods only. Charging it on tax
would mean VHM taking a cut of money owed to the government.

## Results — stock (unit)

| # | Test | Requirement | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Crossing the threshold raises one alert | FR-048 | timestamp set | set | passed |
| 2 | Staying below does not raise a second alert | FR-048 | no change | no change | passed |
| 3 | Replenishing above clears the marker | FR-048 | cleared | cleared | passed |
| 4 | Untracked item never alerts | FR-048 | no change | no change | passed |
| 5 | Threshold of zero means no alerting | FR-048 | no change | no change | passed |

## Results — naira parsing (unit)

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | `2500` → 250,000 kobo | 250,000 | 250,000 | passed |
| 2 | `₦2,500` → 250,000 kobo | 250,000 | 250,000 | passed |
| 3 | `2500.50` → 250,050 kobo | 250,050 | 250,050 | passed |
| 4 | `2.5` → 250 kobo (not 25 or 205) | 250 | 250 | passed |
| 5 | More than two decimals refused, not rounded | null | null | passed |
| 6 | **Internal whitespace refused** | null | null | passed |
| 7 | Round-trips through `koboToNairaInput` exactly | exact | exact | passed |

### Test 6 — a bug found by its own test

The first version stripped all whitespace, so `"2 5 0 0"` parsed as ₦2,500. Worse,
`"2500 50"` — a plausible typo for `2500.50` — would have parsed as **₦250,050**, a
100× overcharge that looks like a valid price. Internal whitespace is now refused
rather than guessed at; surrounding whitespace is still trimmed.

## Results — live database constraints

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Category + item created | created | created | passed |
| 2 | Three default stations seeded exactly once | 3, then 0 | 3, then 0 | passed |
| 3 | Negative price refused | refused | refused | passed |
| 4 | Absurd price refused (kobo typed as naira) | refused | refused | passed |
| 5 | Negative stock refused | refused | refused | passed |
| 6 | Stock on an untracked item refused | refused | refused | passed |
| 7 | **Second default variant refused** | refused | refused | passed |
| 8 | Several non-default variants allowed | allowed | allowed | passed |
| 9 | Required group with zero minimum refused | refused | refused | passed |
| 10 | max_select below min_select refused | refused | refused | passed |
| 11 | max_select = 0 means unlimited | allowed | allowed | passed |

Test 7 needs a partial unique index rather than a check constraint, because the rule
is about *sibling rows* — a check constraint can only see the row being written.

## Results — cross-tenant integrity (live)

These are the highest-value tests in the milestone. Each tries to write a row that
would make two tenant-owned rows disagree about who owns them.

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Item with another business's category | refused | refused | passed |
| 2 | Item with another business's station | refused | refused | passed |
| 3 | **venue_items joining another business's venue to this item** | refused | refused | passed |
| 4 | venue_items within one business allowed (FR-013) | allowed | allowed | passed |
| 5 | Another business's modifier group attached to this item | refused | refused | passed |

Test 3 is why `venue_items` has a trigger. A row there means "venue V sells item I at
price P". If V and I belonged to different businesses, a customer at V would buy
another business's item — and every downstream policy check would compare against the
**venue's** business and correctly allow it. No application-level check could catch
this after the fact, because the data would already be wrong.

## Results — stock audit trail (live)

| # | Test | Requirement | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Adjustment records actor, delta, reason | FR-049 | recorded | recorded | passed |
| 2 | Delta of zero refused | FR-049 | refused | refused | passed |
| 3 | Unrecognised reason refused | FR-049 | refused | refused | passed |
| 4 | **UPDATE to a recorded adjustment refused** | FR-049 | refused | refused | passed |
| 5 | **DELETE of a recorded adjustment refused** | FR-049 | refused | refused | passed |

Tests 4 and 5 enforce append-only. History that can be edited is not history, and
FR-049 requires the trail to be trustworthy.

## Results — console screens with a real session

Real server, real Supabase session, real HTTP. Test file: `tests/db/m3-screens.test.ts`.

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Signed out: `/console/menu` | **404** | 404 | passed |
| 2 | Signed out: `/console/stock` | **404** | 404 | passed |
| 3 | Signed in: menu screen renders | 200 | 200 | passed |
| 4 | Signed in: stock screen renders | 200 | 200 | passed |
| 5 | Business has three stations | 3 | 3 | passed |
| 6 | Bar-only item priced at bar, excluded at restaurant | two different answers | as expected | passed |
| 7 | Zero-stock item persists at zero, not deleted | row survives | survives | passed |
| 8 | Menu page renders the business's real categories | marker present | present | passed |

## The bug the tests caught

`/console/menu` returned **500** with a correct-looking build.

Cause: `actions.ts` has `'use server'` at the top, and a `'use server'` module may
**only export async functions**. It exported `const initialMenuState` — a plain
object. Turbopack does not reject this at build time; it fails when a request tries
to render the page.

Fixed by moving the constant to `app/console/menu/state.ts`. Both client components
import from there.

**Why this is worth recording:** `npm run build` passed, typecheck passed, and 311
unit tests passed while the page was returning 500. Only the live HTTP test caught
it. A build succeeding is not evidence that a page works.

## Acceptance criteria status

| Requirement | Criterion | Test | Status |
|---|---|---|---|
| FR-010 | Hidden item absent from customer menu | `a hidden item is absent, as FR-010 requires` · `hidden item present in menu HTML: false` | **passed** (fixed + verified 2026-12-16 — see below) |
| FR-011 | Required variant cannot be skipped | `omitting the variant on a variant item is refused, not defaulted` | **passed** — server refuses |
| FR-012 | Shared group update reaches all attached items | `THE KEY TEST: a group appears only under the dishes it is attached to` | **passed** at data level; no editor UI yet |
| FR-013 | Bar-only item not orderable at the restaurant | `the bar override does NOT change the restaurant price` · `venue-excluded item present in HTML: false` | **passed** (venue page renders; absence fixed 2026-12-16) |
| FR-014 | Tampered price ignored | `FR-014: there is no way to submit a price` | **passed** — no price input exists |
| FR-048 | Stock decrements, one alert at threshold | `crossing the threshold raises an alert once` · `shouldRaiseLowStockAlert agrees with the marker logic` | **logic verified**; decrement-on-sale arrived with M5 |
| FR-049 | Adjustment history shows actor, delta, reason | `records an adjustment with actor, delta and reason (FR-049)` | **passed** |
| FR-050 | Zero-stock item rejected server-side | `a tracked item at zero is out of stock` | **passed** at resolver + order path (M5) |

### HTTP evidence captured 2026-12-16 (local dev server, real database)

- `GET /console/menu` signed out → **HTTP 404**
- `GET /console/stock` signed out → **HTTP 404**

These routes are real, mounted, and guarded — not a 200 with placeholder copy.

### What changed after this file was first written

**FR-010 and FR-013 were failing their own acceptance criteria.** The original
implementation listed a hidden item in the customer menu labelled "Unavailable", and
listed a venue-excluded item at that venue labelled "Not served here". A probe on
2026-12-16 confirmed both names were present in the served HTML
(`hidden item present in menu HTML: true`). The requirements say *absent*, twice.

Fixed by adding `isAbsentFromCustomerMenu(reason)` in `lib/catalogue.ts` — `hidden` and
`not_offered_at_venue` are dropped from the listing; `out_of_stock` stays visible and
labelled, because FR-050 says "hidden **or** marked sold out" and FR-048 says "is marked
unavailable". The customer menu loader and the order path both follow the same rule, and
a sub-category whose parent is hidden is now closed with it. Re-probed on 2026-12-16:
both names **absent** from the HTML. Unit tests pin the rule
(`what is absent from the customer menu` suite).

### What "partially verified" meant before this fix

FR-048 and FR-050 have criteria phrased against a customer ordering flow; that flow is
M5. At the time this file was first written the ordering surface did not exist, so the
resolver was the level proven. It has since shipped (M5) and the order path refuses both
— so the criteria are now met. This note is kept because the file's earlier wording was
different and a future reader should see that the change was deliberate.

## Not built in this milestone

- **Variant and modifier editor UI.** The schema, the pricing and the validation are
  complete and tested; there is no screen yet for a manager to add "Full / Half" or a
  shared "Extras" group. Recorded as M3 remainder.
- **Item image upload.** `image_url` exists; the console has no uploader. Same reason
  as the branding logo: needs storage credentials and a signed-URL flow.
- **Per-venue pricing UI.** `venue_items` works and is tested; the menu screen edits
  the business price only. Needs the venues screen first.
- **Low-stock alert delivery.** The marker is set correctly; nothing notifies anyone
  yet. That is M6 (notifications).
- **Stock decrement on sale.** Belongs to M5, in the order-creation transaction — it
  must be atomic with the order, not a follow-up job.

## Reproduce

```powershell
$env:PATH = "$env:USERPROFILE\.config\herd\nvm\v24.22.3;$env:PATH"
npm test          # 311 unit, ~4 s
npm run test:db   # 82 live, ~230 s
npm run build
```

Migration applied via `npm run db:push`, which backs up first:
`backups/vhm-orders_2026-12-12_13-11-27_pre-migration.dump` (62.8 KB) and
`….auth.dump` (18.3 KB), both verified restorable by `pg_restore --list`.
