# Gap audit — every requirement, honest status

- **Date:** 2026-12-13
- **Requirement source:** `requirements.md` (68 functional requirements, 8 sub-lettered)
- **Purpose:** the client asked whether earlier milestones had also skipped work. They had.
  This file is the single record of what is genuinely done, what is partial, and what is
  not started, so nothing is discovered late or reported as complete when it is not.

## How to read this

| Mark | Meaning |
|---|---|
| **DONE** | Built, and proven by a test that would fail if it were removed |
| **PARTIAL** | The mechanism exists but a stated part of the requirement does not |
| **MISSING** | Not built at all |

A milestone is **not** "done" unless every requirement it owns is DONE. Using that rule,
**no milestone is fully done**. M1–M3 are close; M4 and M5 are substantially delivered but
have real gaps; M6–M9 have not started.

---

## Summary by milestone

| Milestone | Requirements | Done | Partial | Missing | Honest status |
|---|---|---|---|---|---|
| M1 Foundation | 3 | 3 | 0 | 0 | **done** |
| M2 Tenancy | 10 | 7 | 1 | 2 | **partial** |
| M3 Catalogue | 8 | 5 | 2 | 1 | **partial** |
| M4 Staff & access | 9 | 5 | 1 | 3 | **partial** |
| M5 Ordering | 16 | 12 | 3 | 2 | **partial** |
| M6 Boards & realtime | 7 | 0 | 1 | 6 | **not started** |
| M7 Bookings & loyalty | 6 | 0 | 0 | 6 | **not started** |
| M8 Money | 12 | 0 | 0 | 12 | **not started** |
| M9 Reports & release | 9 | 0 | 1 | 8 | **not started** |
| **Total** | **80** | **33** | **8** | **40** | **~41% complete** |

---

## M1 — Foundation (3/3 done)

| FR | Requirement | Status | Evidence |
|---|---|---|---|
| FR-001 | VHM can provision a business | **DONE** | `/admin/businesses/new` + `tests/db/m2-remainder.test.ts` |
| NFR-004 | Integer money | **DONE** | `lib/money.test.ts` |
| NFR-010 | Env validation fails fast | **DONE** | `lib/env.test.ts` |

---

## M2 — Tenancy, branding, provisioning (7 done · 1 partial · 2 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-001 | Provision a business | **DONE** | — |
| FR-002 | Slugs unique and validated | **DONE** | — |
| FR-002a | One canonical URL per tenant | **DONE** | `lib/tenant-lookup.ts` + tests |
| FR-003 | Business can be suspended | **PARTIAL** | Suspension is enforced on read (`status !== 'active'` → 404) and the DB supports it, but **there is no button anywhere for VHM to suspend or reactivate a business.** Only SQL can do it. |
| FR-004 | Tenant isolation on the server | **DONE** | 12+ refusal cases, RLS, forged-header stripping |
| FR-005 | **Public landing page with signup request** | **MISSING** | `signup_requests` table exists; **there is no signup form and no landing page that collects one.** A prospective business has no way to ask to join. |
| FR-006 | **Super admin approves/rejects a signup** | **MISSING** | No approval screen, no action. |
| FR-006a | Short share links | **DONE** | `/s/[key]` + atomic counter |
| FR-007 | Business controls its theme | **DONE** | `/console/branding`, draft/publish separated |
| FR-008 | **Three menu layouts** | **PARTIAL** | The layout value is **stored and validated**, and the preview shows it, but the **customer menu does not yet render three distinct layouts.** All three currently look the same. |
| FR-009 | VHM attribution not removable | **DONE** | Server-rendered footer, asserted in two tests |

---

## M3 — Catalogue (5 done · 2 partial · 1 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-010 | Manager manages categories and items | **DONE** | `/console/menu` |
| FR-011 | Required variants + optional modifiers | **PARTIAL** | Pricing and server validation are complete and tested. **There is no UI to create variants or modifier groups** — only the seeded extras. A manager cannot add "Full / Half" today. |
| FR-012 | Modifier groups reusable | **DONE** | One shared group edits every attached item; verified in `lib/roles` + live |
| FR-013 | Per-venue availability and pricing | **PARTIAL** | Schema, resolver and triggers are complete and tested. **No UI to set a per-venue price or exclude an item from a venue.** |
| FR-014 | Prices computed server-side | **DONE** | No price field exists in any request |
| FR-048 | Stock levels with low-stock alerts | **PARTIAL** | Levels, thresholds and the alert marker work; stock decrements on sale. **Nothing notifies anyone** — the alert is a marker with no delivery (that is FR-039/M6). |
| FR-049 | Stock adjustments audited | **DONE** | Append-only, actor + delta + reason |
| FR-050 | Out-of-stock cannot be ordered | **DONE** | Refused in the resolver and again at placement |

**Also missing from M3:** item **image upload** (a URL field exists in the schema, no uploader),
and the availability resolver's category rules are tested but a manager cannot close a
category from the menu screen (hide exists for items only).

---

## M4 — Staff, roles, access (5 done · 1 partial · 3 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-041 | Custom roles from permission checkboxes | **DONE** | `/console/roles` — create, edit, copy, delete |
| FR-042 | Staff assigned to venues | **PARTIAL** | `member_venues` table, RLS and the cross-tenant trigger are complete and tested; venue scope is evaluated by `lib/policy.ts`. **No UI to assign a person to a venue.** |
| FR-043 | Staff invites and deactivation | **DONE** | `/console/staff`, `/invite`; no email provider, so links are copied by hand |
| FR-044 | **Shifts define who is on duty** | **MISSING** | No table, no screen. |
| FR-045 | **Manager creates checklists** | **MISSING** | No table, no screen. |
| FR-046 | **Staff complete tasks with timestamps** | **MISSING** | No table, no screen. |
| FR-047 | **Manager assigns a one-off task** | **MISSING** | No table, no screen. |
| NFR-002 | MFA for platform admins | **DONE** | Enforced at the database, not just the UI |
| NFR-003 | Roles cannot escalate | **DONE** | Owner holds everything; non-owners grant only what they hold |

**Also missing:** password reset beyond Supabase's raw recovery link, and ownership transfer
(recorded, deliberately not built).

---

## M5 — Ordering (12 done · 3 partial · 2 missing)

| FR | Requirement | Status | Gap |
|---|---|---|---|
| FR-015 | QR per service point, **regenerate + print sheet** | **PARTIAL** | QR tokens and URLs work. **No regenerate button, no printable sheet.** A sticker cannot be replaced without SQL. |
| FR-016 | Inactive until staff activate | **DONE** | UI toggle + server refusal + test |
| FR-017 | **Guest chooses join or order separately** | **DONE** | The customer page offers both when a bill is already open at the table. Joining appends to the existing bill and recomputes its totals; separating creates a second order on the same session. Joining requires the guest token issued to whoever opened the bill, so a passer-by cannot append to a stranger's tab — and a retried join cannot append the same round twice. Proven in `tests/db/ordering-loop.test.ts` (5 join cases). |
| FR-018 | Sessions closed deliberately | **DONE** | Closing refuses while money is outstanding. An unpaid close requires `closure_reason = 'unpaid_staff_override'`, and the DB constraint makes the reason non-null on every closed session. `closed_by` records who. Proven live. |
| FR-019 | **Idle auto-close after 6h** | **MISSING** | `last_activity_at` is maintained by a trigger; **no sweep runs.** |
| FR-020 | Two independent status tracks | **DONE** | Separate enums, separate actions |
| FR-020a | Kitchen only sees paid orders | **DONE** | DB trigger `orders_enforce_payment_trg` refuses `new → accepted` while unpaid under `before_kitchen`; the board also hides the Accept button. Proven live both ways. |
| FR-020b | Payment timing per business | **DONE** | `businesses.payment_timing` enum (`before_kitchen` default · `at_completion`). Proven live: the same unpaid order is refused under one setting and accepted under the other. |
| FR-020c | Cash at table, staff recorded | **DONE** | The board offers "Record cash paid"; there is no guest-facing route that can set `payment_status`. Enforced because the customer action never takes a payment field. |
| FR-021 | Only legal transitions | **DONE** | Refused in the action and pinned by a test |
| FR-022 | Guest places an order | **PARTIAL** | Cart, order, reference work. **No phone field in the UI (the action accepts one), no discount code, no pay-online choice, and no status page** — the guest sees a reference and nothing else. |
| FR-023 | **Staff take an order for a guest** | **DONE** | `/console/orders/take`, guarded by `order.create.staff`. A waiter picks the table, taps items, and the order goes to the kitchen **priced by the same code as a guest's own order** — `placeStaffOrder` and `placeOrder` share one write path, and a live test asserts the two channels produce identical totals. `channel = 'staff'` and `created_by` are recorded, so waiter orders are distinguishable in the board and in later reports. Proven in `tests/db/staff-order.test.ts` (8 cases) and by hand in a browser (ORD-261214-00027). |
| FR-024 | Reject or cancel with a reason | **PARTIAL** | Reject exists. **No reason is captured, and no refund decision is offered** — both explicitly required. |
| FR-025 | Full total breakdown | **DONE** | Subtotal, discount, service charge, VAT, platform service fee and total are each a visible line, on the customer cart and in the stored order. `service_fee_kobo` is persisted with a `<= subtotal` constraint. Proven in `lib/money.test.ts` and the ordering loop. |
| FR-026 | Duplicate submission creates one order | **DONE** | Idempotency key + unique index + test. **Also covers a joined round**: a retried "add to my bill" is refused by a unique index on `(order_id, idempotency_key)` rather than appending twice. |
| FR-037 | Orders split into station tickets | **DONE** | One ticket per station, snapshotted station name |

---

## M6 — Boards and realtime (0 done · 1 partial · 6 missing) — **not started**

| FR | Requirement | Status |
|---|---|---|
| FR-038 | Station boards are real-time | **MISSING** — staff must refresh |
| FR-039 | New-order alerts with sound | **MISSING** |
| FR-040 | Board survives refresh and reconnect | **MISSING** |
| FR-053 | Bookings on staff boards | **MISSING** (depends on M7) |
| FR-063 | Customer order status page | **MISSING** (also blocks FR-022) |
| FR-064 | Customer web push best-effort | **MISSING** |
| FR-065 | Staff actions queue when offline | **MISSING** |

---

## M7 — Bookings, discounts, loyalty (0/6) — **not started**

FR-051 bookable resources · FR-052 double-booking impossible · FR-054 loyalty accrual ·
FR-055 discount codes with limits · FR-056 discount validation server-side ·
FR-053 bookings on boards (listed under M6 in the milestone plan).

**Note:** `discount_kobo` exists on `orders` and is validated (`discount <= subtotal`), but
no code path sets it. That is scaffolding, not the feature.

---

## M8 — Money (0/12) — **not started**

FR-027 Paystack · FR-028 webhook verification · FR-029 append-only ledger ·
FR-030 tiered commission · FR-031 VHM bears gateway fee · FR-031a margin visibility ·
FR-032 commission shown to the business · FR-033 payouts require settled funds ·
FR-034 reserve held and released · FR-035 payout recorded and reversible ·
FR-036 automatic payout earned · FR-058 reports separate cash from online.

**The pure maths is built and well tested** (`lib/money.ts`: commission tiers, gateway fee,
margin, reserve, `applyBps`). **No table, no endpoint, no wallet, no ledger.** The wallet
card on the console links to a page that does not exist.

---

## M9 — Reports, platform console, release (0 done · 1 partial · 8 missing)

| FR | Requirement | Status |
|---|---|---|
| FR-057 | Owner dashboard across venues | **MISSING** |
| FR-058 | Reports separate cash from online | **MISSING** |
| FR-059 | Staff activity report | **MISSING** |
| FR-060 | Platform dashboard | **PARTIAL** — lists businesses and links to provisioning; no metrics |
| FR-061 | Commission overrides per business | **MISSING** — column exists, no UI |
| FR-062 | Audit log immutable | **PARTIAL** — `audit_log` is append-only by trigger and used by some actions, but most actions do not write to it |
| FR-005 / FR-006 | Landing page, signup, approval | **MISSING** (listed under M2) |
| NFR-001/006/007/008/009 | Accessibility, performance, security review, deployment, rollback | **MISSING** — runbooks exist for deploy and recovery; no a11y or performance pass |

---

## Non-functional requirements

| NFR | Requirement | Status |
|---|---|---|
| NFR-001 | Accessibility | **NOT STARTED** — no axe scan, no keyboard audit |
| NFR-002 | MFA for platform admins | **DONE** |
| NFR-003 | No privilege escalation | **DONE** |
| NFR-004 | Integer money | **DONE** |
| NFR-005 | Webhooks idempotent | **NOT STARTED** (M8) |
| NFR-006 | Performance targets | **NOT STARTED** |
| NFR-007 | Backup and restore | **DONE** — with the off-site gap recorded |
| NFR-008 | Deployment | **PARTIAL** — live on Vercel; no rollback drill |
| NFR-009 | Monitoring | **NOT STARTED** |
| NFR-010 | Env validation | **DONE** |

---

## What this means

**26 of 77 functional requirements are genuinely done.** The foundation is sound: tenancy,
authorisation, catalogue pricing, order placement and the state machine are real and tested.
Everything that makes it operable by a real business day to day — staff taking orders at a
table, realtime boards, payments, bookings, reports, and the signup journey — is not built.

## The 10 highest-impact gaps, in order

| # | Gap | Why it matters |
|---|---|---|
| 1 | **FR-023 staff take an order** | A waiter cannot take an order. That is most of a real restaurant's volume. |
| 2 | **FR-038 realtime board** | Staff must refresh. Unusable on a busy shift. |
| 3 | **FR-027/028 payment** | No online payment at all. Cash only. |
| 4 | **FR-017 join or order separately** | Two parties at one table cannot both be served correctly. |
| 5 | **FR-025 full breakdown** | The platform service fee is never shown. That is a commercial and legal gap. |
| 6 | **FR-011 variant/modifier UI** | A manager cannot create "Full / Half" without SQL. |
| 7 | **FR-013 per-venue pricing UI** | Built in the database, unreachable by a manager. |
| 8 | **FR-005/006 signup + approval** | No business can ask to join. |
| 9 | **FR-019 idle auto-close** | Tables stay open forever, blocking the next guest. |
| 10 | **FR-063 customer status page** | A guest has a reference and no way to check it. |

## Recommendation

Finish M5 properly before M6 — specifically FR-023, FR-017, FR-022 (phone + status page),
FR-025, FR-015 (regenerate + print), FR-018 (unpaid reason). Those are all small and they
close the loop a real restaurant needs. Then M6 (realtime) makes it usable on a shift.
