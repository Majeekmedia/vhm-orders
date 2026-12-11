# Tasks — VHM Orders

> Each task is small enough to review, traces to at least one `FR-`, and states
> how it will be verified. **Files existing is not completion.** Only one task
> may be `in-progress`.

## Legend

| Field | Meaning |
|---|---|
| `Status` | `todo` · `in-progress` · `done` · `blocked` |
| `Requirements` | `FR-###` ids this task satisfies |
| `Files` | what is expected to change (keeps diffs honest) |
| `Verify` | the exact command/check that proves it works |
| `Evidence` | path to the artefact that recorded the result |
| `Depends` | task ids that must be done first |

---

### T-001 — Pin the runtime and scaffold Next.js

- **Status:** todo
- **Requirements:** FR-001, FR-004, NFR-004
- **Files:** `package.json`, `tsconfig.json`, `.nvmrc`, `next.config.ts`, `.gitignore`
- **Depends:** —
- **Verify:** `node -v` reports 24.x; `npm run build` succeeds on a clean checkout
- **Evidence:**
- **Risk:** high — every later task sits on this

### T-002 — Environment validation and health endpoint

- **Status:** todo
- **Requirements:** FR-001, NFR-010
- **Files:** `lib/env.ts`, `app/api/health/route.ts`, `.env.example`
- **Depends:** T-001
- **Verify:** `/api/health` returns 200 with runtime versions; removing a required variable makes the build fail with a named error
- **Evidence:**
- **Risk:** low

### T-003 — Money module with integer kobo arithmetic

- **Status:** todo
- **Requirements:** NFR-004, FR-014, FR-025
- **Files:** `lib/money.ts`, `lib/money.test.ts`
- **Depends:** T-001
- **Verify:** unit tests prove totals, commission (5% to ₦20,000 then 2.5%, capped ₦2,000) and reserve all return integers; no float drift on repeated addition
- **Evidence:**
- **Risk:** high — money bugs are unrecoverable

### T-004 — Supabase project, schema migrations, RLS baseline

- **Status:** todo
- **Requirements:** FR-004
- **Files:** `supabase/migrations/*`, `supabase/config.toml`, `lib/db.ts`
- **Depends:** T-002
- **Verify:** migrations apply to a disposable database from empty; a money-column lint test asserts `BIGINT` everywhere; RLS enabled on every business-owned table
- **Evidence:**
- **Risk:** high — schema is the most expensive thing to change later

### T-005 — Tenant resolution middleware and reserved slugs

- **Status:** todo
- **Requirements:** FR-002, FR-004
- **Files:** `middleware.ts`, `lib/tenant.ts`, `lib/reserved-slugs.ts`
- **Depends:** T-004
- **Verify:** unknown subdomain returns 404 with no default tenant; `admin` and `app` cannot be provisioned as slugs; cross-tenant read by id returns 404 with no leaked fields
- **Evidence:**
- **Risk:** high — this is the isolation boundary

### T-006 — Super admin provisioning of a business

- **Status:** todo
- **Requirements:** FR-001, FR-003
- **Files:** `app/(platform)/businesses/**`, `lib/provisioning.ts`
- **Depends:** T-005
- **Verify:** provisioning creates business, owner and five preset roles exactly once; re-running does not duplicate; suspension blocks the customer site and unsuspension restores it with no data loss
- **Evidence:**
- **Risk:** medium

### T-007 — Public landing page and signup request

- **Status:** todo
- **Requirements:** FR-005, FR-006
- **Files:** `app/(marketing)/page.tsx`, `app/(marketing)/request/page.tsx`, `lib/signup-requests.ts`
- **Depends:** T-005
- **Verify:** submitting the form creates a pending request and creates no business, user or slug; approval provisions exactly once; rejection records a reason
- **Evidence:**
- **Risk:** low

### T-008 — Branding, theme tokens and the VHM badge

- **Status:** todo
- **Requirements:** FR-007, FR-008, FR-009
- **Files:** `app/(tenant)/**`, `components/theme.tsx`, `lib/branding.ts`
- **Depends:** T-005
- **Verify:** unpublished theme changes do not appear to customers until published; each of the three layouts renders and persists; the "Powered by Village Headmaster" badge appears in the served HTML and no setting removes it
- **Evidence:**
- **Risk:** medium

### T-009 — Catalogue CRUD with variants and modifier groups

- **Status:** todo
- **Requirements:** FR-010, FR-011, FR-012
- **Files:** `app/(tenant)/manage/menu/**`, `lib/catalogue.ts`
- **Depends:** T-008
- **Verify:** a required variant cannot be omitted; a modifier group reused on two items edits once; an archived item disappears from the customer menu but stays on old orders
- **Evidence:**
- **Risk:** medium

### T-010 — Per-venue availability and price override

- **Status:** todo
- **Requirements:** FR-013, FR-014
- **Files:** `lib/catalogue.ts`, `lib/pricing.ts`, tests
- **Depends:** T-009
- **Verify:** the same item shows ₦2,000 at the restaurant and ₦2,500 at the bar; tampering with a posted price does not change the charged total
- **Evidence:**
- **Risk:** medium

### T-011 — Service points and QR codes

- **Status:** todo
- **Requirements:** FR-015, FR-016, FR-019
- **Files:** `app/(tenant)/t/[qrToken]/page.tsx`, `lib/service-points.ts`, `lib/qr.ts`
- **Depends:** T-008
- **Verify:** scanning an inactive point shows "ask staff to open this table" and the server refuses the order; activating it permits ordering; a QR token is not guessable or sequential
- **Evidence:**
- **Risk:** medium

### T-012 — Order sessions with join or separate ordering

- **Status:** todo
- **Requirements:** FR-017, FR-018, FR-019
- **Files:** `lib/sessions.ts`, `app/(tenant)/staff/points/page.tsx`
- **Depends:** T-011
- **Verify:** a second guest at an occupied table can join the shared session or order separately; a partial unique index prevents two open sessions on one point; idle auto-close fires
- **Evidence:**
- **Risk:** medium

### T-013 — Order creation with snapshots and the state machine

- **Status:** todo
- **Requirements:** FR-020, FR-021, FR-022, FR-024, FR-025, FR-026
- **Files:** `lib/orders.ts`, `app/(tenant)/checkout`, migrations
- **Depends:** T-010, T-012
- **Verify:** duplicate submit with the same idempotency key creates one order; an illegal transition is rejected server-side; cancelling without a reason is refused; line snapshots survive a later menu edit; the total breakdown sums exactly
- **Evidence:**
- **Risk:** high — the core of the product

### T-014 — Staff-side ordering

- **Status:** todo
- **Requirements:** FR-023, FR-024
- **Files:** `app/(tenant)/staff/orders/**`
- **Depends:** T-013
- **Verify:** a waiter can build and submit an order on behalf of a guest; it is attributed to that staff member and appears on the correct board
- **Evidence:**
- **Risk:** medium

### T-015 — Station routing and tickets

- **Status:** todo
- **Requirements:** FR-037
- **Files:** `lib/board.ts`, migrations
- **Depends:** T-013
- **Verify:** a mixed order splits into a kitchen ticket and a bar ticket; the kitchen board shows no drinks and the bar board no food (AC-006)
- **Evidence:**
- **Risk:** medium

### T-016 — Station boards with realtime and polling fallback

- **Status:** todo
- **Requirements:** FR-038, FR-040
- **Files:** `app/(tenant)/staff/board/[station]/**`, `components/realtime.tsx`
- **Depends:** T-015
- **Verify:** a new ticket appears within 2 s; with 4 open tickets a 60 s network drop resumes without losing state; the reconnecting banner is shown while offline
- **Evidence:**
- **Risk:** medium-high

### T-017 — Push notifications with sound

- **Status:** todo
- **Requirements:** FR-039, FR-064
- **Files:** `lib/push.ts`, `public/sw.js`, `app/api/push/subscribe/route.ts`
- **Depends:** T-016
- **Verify:** an Android device receives a push with sound for a new order; an iOS device without PWA install shows the documented limitation rather than silently claiming success
- **Evidence:**
- **Risk:** medium

### T-018 — Offline write queue

- **Status:** todo
- **Requirements:** FR-065
- **Files:** `lib/offline-queue.ts`, tests
- **Depends:** T-016
- **Verify:** an action taken while offline replays exactly once on reconnect; the server rejects an illegal transition produced by a stale queue
- **Evidence:**
- **Risk:** medium-high

### T-019 — Custom roles and venue scope enforcement

- **Status:** todo
- **Requirements:** FR-041, FR-042, FR-043
- **Files:** `lib/policy.ts`, `lib/permissions.ts`, `app/(tenant)/manage/roles/**`
- **Depends:** T-005
- **Verify:** a bar-only waiter gets 403 on a restaurant order by direct URL; a role cannot be saved with a permission the actor lacks; a business cannot be left without `business.manage`; the permission × route matrix test passes
- **Evidence:**
- **Risk:** high — authorisation prevents every other breach

### T-020 — Shifts, checklists and assigned tasks

- **Status:** todo
- **Requirements:** FR-044, FR-045, FR-046, FR-047
- **Depends:** T-019
- **Files:** `app/(tenant)/staff/tasks/**`, `lib/tasks.ts`
- **Verify:** a completed task records who and when; a one-off task assigned to one staff member is invisible to another
- **Evidence:**
- **Risk:** low

### T-021 — Inventory levels, adjustments and usage report

- **Status:** todo
- **Requirements:** FR-048, FR-049, FR-050
- **Depends:** T-009
- **Files:** `app/(tenant)/manage/stock/**`, `lib/stock.ts`
- **Verify:** ordering decrements stock inside the order transaction; two concurrent orders cannot both take the last portion; a zero-stock item is refused even when posted directly; every adjustment writes an audit row
- **Evidence:**
- **Risk:** medium

### T-022 — Court and room resources with slot booking

- **Status:** todo
- **Requirements:** FR-051, FR-052, FR-053
- **Depends:** T-011
- **Files:** `app/(tenant)/book/[resourceSlug]/**`, `app/(tenant)/staff/bookings/**`, migrations
- **Verify:** two concurrent bookings for one slot — exactly one succeeds, enforced by the exclusion constraint; peak and off-peak prices apply correctly
- **Evidence:**
- **Risk:** medium

### T-023 — Discount codes and loyalty

- **Status:** todo
- **Requirements:** FR-054, FR-055, FR-056
- **Depends:** T-013
- **Files:** `lib/discounts.ts`, `lib/loyalty.ts`
- **Verify:** an expired or exhausted code is rejected; a discount cannot exceed the subtotal; loyalty credits once per paid order and is reversed on refund
- **Evidence:**
- **Risk:** medium

### T-024 — Paystack initialise and signed webhook

- **Status:** todo
- **Blocked by:** T1 in `design.md`
- **Requirements:** FR-027, FR-028
- **Depends:** T-013
- **Files:** `lib/payments.ts`, `app/api/webhooks/paystack/route.ts`
- **Verify:** an invalid signature leaves the order unpaid and returns 401; three identical webhooks credit once (NFR-005); an amount mismatch quarantines the payment and never marks it paid
- **Evidence:**
- **Risk:** **highest** — human approval required before merge

### T-025 — Append-only ledger and derived wallet balance

- **Status:** todo
- **Requirements:** FR-029, FR-031, FR-032
- **Depends:** T-024
- **Files:** `lib/ledger.ts`, `lib/ledger.test.ts`, migrations
- **Verify:** the ledger sum equals available plus reserve to the kobo (AC-004); `UPDATE` and `DELETE` on `ledger_entries` are denied at the database level; commission appears on the order for the business to see; a counter-entry corrects a mistake without editing history
- **Evidence:**
- **Risk:** **highest**

### T-026 — Ledger reconciliation job

- **Status:** todo
- **Requirements:** FR-029, FR-032
- **Depends:** T-025
- **Files:** `lib/reconciliation.ts`, `app/api/cron/reconcile-ledger/route.ts`
- **Verify:** seeded with a deliberately corrupted `cached_balance_kobo`, the job detects the mismatch, logs it, and rebuilds the cache from the ledger; with a correct cache it reports zero drift and changes nothing
- **Evidence:**
- **Risk:** medium — this is what makes the cached balance safe to trust

### T-026 — Tiered commission and cash orders

- **Status:** todo
- **Requirements:** FR-030, FR-058
- **Depends:** T-025
- **Files:** `lib/money.ts`, `lib/commission.ts`, tests
- **Verify:** ₦10,000 earns ₦500; ₦100,000 hits the ₦2,000 cap; a cash order produces no commission entry (AC-003); a per-business override applies
- **Evidence:**
- **Risk:** high

### T-027 — Payouts with reserve and settlement

- **Status:** todo
- **Requirements:** FR-033, FR-034, FR-035, FR-036
- **Depends:** T-026
- **Files:** `lib/payouts.ts`, `app/(tenant)/manage/wallet/**`
- **Verify:** payout is refused below ₦5,000 or with unsettled funds; a failed transfer releases the hold with a compensating entry; the reserve releases after 7 days; a payout can be traced from request to provider reference
- **Evidence:**
- **Risk:** high

### T-028 — Owner and platform dashboards with reports

- **Status:** todo
- **Requirements:** FR-057, FR-059, FR-060, FR-061
- **Depends:** T-026
- **Files:** `app/(tenant)/manage/page.tsx`, `app/(platform)/page.tsx`, `lib/reports.ts`
- **Verify:** venue reports and the consolidated view agree; cash and online are separated; a super admin commission override changes the next order's commission; a venue-scoped manager sees only their venue
- **Evidence:**
- **Risk:** medium

### T-029 — Immutable audit log

- **Status:** todo
- **Requirements:** FR-062
- **Depends:** T-019
- **Files:** `lib/audit.ts`, migrations
- **Verify:** every privileged action writes an audit row with actor, entity, before and after; no endpoint can update or delete an audit row
- **Evidence:**
- **Risk:** medium

### T-030 — Customer live status page and account

- **Status:** todo
- **Requirements:** FR-063, FR-054
- **Depends:** T-013
- **Files:** `app/(tenant)/order/[reference]/**`, `app/(tenant)/account/**`
- **Verify:** status changes appear within 10 s without interaction; a customer cannot read another customer's order by reference guessing; a guest can claim an account after ordering
- **Evidence:**
- **Risk:** medium

### T-031 — Security review, accessibility and cross-tenant suite

- **Status:** todo
- **Requirements:** FR-004, FR-041, NFR-002, NFR-003, NFR-006, NFR-007, NFR-008, NFR-009
- **Depends:** T-019, T-024, T-029
- **Files:** `.aidev/evidence/security-review.md`, tests
- **Verify:** cross-tenant suite reports zero leaks; axe finds no critical violations at 320/768/1440; iOS Safari and Android Chrome manual pass documented
- **Evidence:**
- **Risk:** high

### T-032 — Release runbook, backup restore test and smoke tests

- **Status:** todo
- **Requirements:** FR-001, FR-003, NFR-008
- **Depends:** T-031
- **Files:** `.aidev/evidence/release-checklist.md`, `docs/runbook.md`
- **Verify:** a database backup is restored into a disposable project and dated; production smoke tests pass; the rollback path is executed once in staging
- **Evidence:**
- **Risk:** high
---

## Task dependency order

> Foundational work first. A dependent feature may not start before its task
> dependency is `done`.

```
T-001 ─▶ T-002 ─┬─▶ (catalogue UI)
                │
                ├─▶ T-003 ─▶ T-004
                │
                └─▶ (cart) ─▶ (checkout) ─▶ (payment) ─▶ (order history)
```
