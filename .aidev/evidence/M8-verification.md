# M8 â€” Money: payment, ledger, commission, wallet, payout

- **Milestone:** M8
- **Status:** in-progress (skeleton built and tested; sandbox payment not yet exercised)
- **Requirements:** FR-027, FR-028, FR-029, FR-030, FR-031, FR-031a, FR-032,
  FR-033, FR-034, FR-035, FR-036
- **Started:** 2026-12-22

## Client decision 2026-12-22 â€” reserve OFF, commission flat 2.5% capped â‚¦5,000

The two number questions raised on 2026-12-22 were settled by the client:

1. **Reserve is dropped for now.** The 5% refund reserve hold is not taken from
   customers' money. `computeReserve` defaults to 0; `planOnlinePayment` posts no
   `reserve_hold` entry when the rate is 0; migration `20261232000000` sets the
   `businesses.reserve_pct_bps` column default to 0 and resolves the existing
   businesses (all demo/test data) to 0. The mechanism remains for a business that
   opts in later.
2. **Commission is a flat 2.5%, capped at â‚¦5,000 per order.** Replaces the tiered
   5% of first â‚¦20,000 + 2.5% above, capped â‚¦2,000. `DEFAULT_COMMISSION` in
   `lib/money.ts` was updated (flat rate via equal tier rates; cap â‚¦5,000).

Consequences for the requirement numbers, updated in `requirements.md`:

- FR-030: â‚¦10,000 â†’ â‚¦250 commission; â‚¦50,000 â†’ â‚¦1,250; â‚¦500,000 â†’ capped â‚¦5,000
  (cap binds at â‚¦200,000).
- FR-034: default â€” nothing held; a â‚¦10,000 online payment is fully available.
- FR-031a break-even moved: with a â‚¦50 service fee and 2.5% commission the
  platform loses money below â‚¦5,000 (was â‚¦1,429).
- Gap audit: FR-030 DONE, FR-034 DONE (reserve is off by default; opt-in path
  unit-tested and the daily release cron exists). M8 = 4 done / 6 partial / 1
  missing; FR total 51 done / 11 partial / 11 missing (70%).
- Tests updated: `lib/money.test.ts` (42), `lib/ledger.test.ts` (26); full unit
  suite 706 passed, `tests/db/m8-money.test.ts` 6/6 against the live schema.

**Backup before the migration:** `backups/vhm-orders_2026-12-22_18-12-48_m8-reserve-off.dump`.

## Definition of done (written before any code)

```
Requirements:  FR-027, FR-028, FR-029, FR-030, FR-031, FR-031a, FR-032,
               FR-033, FR-034, FR-035, FR-036
Files:         supabase/migrations/20261231000000_m8_money.sql,
               lib/ledger.ts, lib/ledger.test.ts,
               lib/paystack.ts, lib/paystack.test.ts,
               lib/payment-webhook.ts,
               app/api/webhooks/paystack/route.ts,
               app/console/wallet/**, app/admin/payouts/**,
               app/api/cron/release-reserves/route.ts,
               tests/db/m8-money.test.ts
Tests:         three identical webhooks credit once (NFR-005);
               amount mismatch is quarantined, not credited;
               ledger sum equals available plus reserve to the kobo (AC-004);
               a cash order produces no commission entry (AC-003);
               wallet balance derives from the ledger, never a scalar;
               payout refused below â‚¦5,000 or with held funds;
               failed transfer releases the hold.
Review:        every new money function is pure and unit-tested; the ledger
               append is the single writer for balances.
Evidence:      .aidev/evidence/M8-verification.md (this file)
```

## What was built (2026-12-22)

| File | Purpose |
|---|---|
| `supabase/migrations/20261231000000_m8_money.sql` | `payments`, `webhook_events`, `wallets`, `ledger_entries` (append-only trigger + cache-sync trigger), `platform_ledger_entries`, `bank_accounts`, `payouts` (aal2 restrictive RLS) |
| `supabase/migrations/20261232000000_m8_reserve_off_commission_flat.sql` | `businesses.reserve_pct_bps` default 500 -> 0; existing (demo/test) businesses resolved to 0 |
| `lib/ledger.ts` | Pure: `deriveWalletBalance`, `planOnlinePayment`, `checkPayoutAllowed`, `holdsDueForRelease`, `planReserveRelease` |
| `lib/ledger.test.ts` | 26 tests: AC-004 sum, AC-003 cash, flat 2.5% commission, cap â‚¦5,000, gateway fee platform-only, negative margin, payout floor, reserve opt-in + release |
| `lib/paystack.ts` | Signature verification (both `x-paystack-signature` and `Paystack-Signature`), `webhookEventId`, `reconcileChargeSuccess`, `initializeTransaction`, `initiateTransfer` |
| `lib/paystack.test.ts` | 26 tests: valid/tampered/wrong-secret signatures, replay window, duplicate event id, amount/currency quarantine, secret resolution |
| `lib/payment-webhook.ts` | Idempotent webhook processing: claim event â†’ reconcile â†’ confirm â†’ ledger |
| `app/api/webhooks/paystack/route.ts` | Raw-body HMAC verify, 200 for every decidable outcome, 500 only when we could not persist |
| `app/api/cron/release-reserves/route.ts` | 7-day reserve release sweep, `CRON_SECRET` guarded, in `vercel.json` (daily) |
| `app/console/wallet/**` | Wallet balance (derived from ledger), statement, payout request |
| `app/admin/payouts/**` | Approve/fail payout, Paystack transfer, ledger debit/reversal |
| `tests/db/m8-money.test.ts` | 6 live DB tests: append-only, cache==ledger, AC-004, NFR-005 unique, one release per hold, aal2 policy |

## Verification â€” what actually ran

| Check | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm run test` (unit) | **706 passed** (41 files), including 42 money + 26 ledger + 26 paystack + 7 gap-audit |
| `npm run test:db -- tests/db/m8-money.test.ts` | **6 passed** against the live Supabase schema |
| `npm run build:only` | passed (webhook + cron routes compile) |
| Migration applied | `20261231000000_m8_money.sql`, with pre-migration backup `backups/vhm-orders_2026-12-22_12-52-04_m8-money.dump` |

## Acceptance criteria â€” honest state

| AC | Requirement | State |
|---|---|---|
| AC-001 | Guest orders and pays online | **PARTIAL** â€” code path complete; **no live Paystack sandbox run** (no sandbox keys in `.env.local`) |
| AC-003 | Cash order, zero commission | **PASS** â€” cash never reaches `planOnlinePayment`; unit-tested |
| AC-004 | Wallet reconciles | **PASS** â€” DB test proves cache == ledger sum and derived total == literal sum |
| NFR-005 | Webhooks idempotent | **PASS** â€” UNIQUE `(provider, event_id)` proven by DB test; replay returns `duplicate` |

## Requirement inconsistencies found â€” **RESOLVED by the 2026-12-22 decision**

1. **FR-034's acceptance arithmetic did not add up.** It said a â‚¦10,000 payment
   leaves "â‚¦9,250 available and â‚¦462.50 held in reserve", which double-counted the
   gateway fee that FR-031 forbids deducting and did not sum to â‚¦10,000.
   **Resolved:** the client dropped the reserve for now â€” reserve defaults to 0, so
   a â‚¦10,000 payment is fully available (no hold). FR-034 rewritten accordingly.
2. **FR-030's acceptance contradicted its behaviour text** (progressive â‚¦1,750 vs
   "â‚¦2,000 cap applied"). **Resolved:** the client chose a flat **2.5% capped at
   â‚¦5,000**; FR-030 rewritten and `lib/money.ts` updated. â‚¦50,000 â†’ â‚¦1,250 now.

## Test-data note (data safety) â€” CLEANED 2026-12-22 with explicit owner approval

The first run of `tests/db/m8-money.test.ts` wrote 5 ledger entries into the **zema
demo business's wallet** (`m8test-*` and `m8rel-*` references; cached balance 900,000
kobo). The test was corrected to use a throwaway `zz-test-*` business (cleans up by
cascade).

The 5 entries were deleted on 2026-12-22 after the owner gave explicit approval:

- backup first: `backups/vhm-orders_2026-12-22_17-31-27_before-m8-test-ledger-delete.dump`
  (282 KB, 41 table-data entries; `.auth.dump` 18.9 KB, 2 entries â€” both verified by `pg_restore --list`)
- one transaction: assert exactly the 5 expected references (and NO other zema ledger rows),
  `ALTER TABLE ledger_entries DISABLE TRIGGER ledger_entries_append_only`, delete the 5,
  recompute `wallets.cached_balance_kobo` from the remaining ledger (0), re-enable the trigger
- verified: `remaining zema ledger rows = 0`, `zema wallet cache = 0`, trigger enabled again
- one residue remains in `webhook_events` (`m8test-event-1797944035919`, no business_id) â€”
  harmless, flagged to the owner

## Tally

```
passed: 8 Â· failed: 0 Â· blocked: 0
```

(passed = typecheck, 699 unit tests, 6 DB tests, build â€” the verification steps that
ran. AC-001 sandbox payment is **blocked on Paystack keys**, not failed.)

## Client decision 2026-12-22 - online-only ordering (ordering path, not M8 money)

The client settled the ordering model in this session:

> "cash orders shouldnt even be processed via the platform. we want the platform to only
> process orders paid for by customers first before they even get their order."

The flow, in the client's words: the customer scans the QR, sees the menu items (with a
popup asking table number if table numbers exist for the venue - an option the owner can
enable or disable per venue in venue settings), selects items, checks out and pays via
Paystack. On payment approval, the staff assigned to the venue get the order and process
and serve the customer, then mark the order delivered/completed.

What changed (migrations `20261233000000_venue_ask_table_on_scan.sql` and
`20261234000000_online_only_orders.sql`, both applied with a backup taken first):

- Every order is created `payment_status = 'pending_payment'`, `payment_method = 'online'`
  (`lib/place-order.ts`). The "How would you like to pay?" choice is gone from the cart.
- The kitchen gate trigger now refuses `new -> accepted` while `payment_status <> 'paid'`
  unconditionally; `businesses.payment_timing` is retired (forced to `before_kitchen`,
  not consulted).
- `payment.record_cash` is removed from the permission set, the Manager and Cashier presets,
  the roles UI, and the offline queue. The board no longer offers "Record cash paid"; unpaid
  orders sit in a read-only "Waiting for online payment" list.
- `venues.ask_table_on_scan` (default true) with a toggle on `/console/venues` (Venue
  settings). When on and the venue has tables, the venue page shows the table picker before
  the menu; when off, the menu is presented directly.

Verification run 2026-12-24:

- `npm run typecheck` - clean
- `npm run test` - 41 files, 706 unit tests passed
- `npm run test:db -- tests/db/ordering-loop.test.ts` - 23 passed (updated 2 assertions
  for `pending_payment`; inverted the `at_completion` test to assert the gate holds)
- `npm run test:db -- tests/db/staff-order.test.ts tests/db/m8-money.test.ts` - 14 passed
- `npm run build:only` - succeeded
- `node scripts/count-gap-audit.mjs` + `tests/unit/gap-audit.test.ts` - 7 passed


Follow-up verification 2026-12-24 (after the first commit):

- `npm run test:e2e` - 2 passed. The checkout is now online-only, so the E2E asserts the
  pay-timing UI is gone, captures the Paystack redirect, reads the created order from the
  database as `pending_payment` / `online`, simulates the verified webhook, then follows
  the status page through accept -> preparing -> ready with an offline replay applied once.
- `npm run test:db -- tests/db/m6-status-board.test.ts` - 7 passed (the replay test now
  marks its own order paid first, because the payment gate fires before the transition
  check).

Live checks after pushing `bd4d761` + `fff1082`:

- `GET https://order.vhm.ng/api/health` - 200, configuration ok
- `GET https://order.vhm.ng/signup` - 200
- `GET https://order.vhm.ng/zema/t/<qr_token>` - 200 (a real active table token)
- `GET https://order.vhm.ng/zema/v/main-restaurant` - 200
- the deployed JS chunk contains "You will pay online" (the online-only checkout)
- `venues.ask_table_on_scan` is live in the database (true for both venues)

## Tally for the online-only change

```
passed: 9 - failed: 0 - blocked: 0
```

(passed = typecheck, 706 unit tests, 23 ordering-loop DB tests, 14 staff/m8 DB tests,
7 board DB tests, 42 ordering/schema/roles DB tests, build, gap-audit test, 2 Playwright
E2E. Nothing failed and nothing was skipped. The live HTTP/DB checks above were run on
top of these.)


## Client decision 2026-12-24 - one QR code per VENUE (correcting the per-table QR)

The client corrected the QR model:

> "for the qrcodes, it shouldnt be per table, it should be per venue. That was the reason
> why i said upon scanning a venues qrcode (that has been printed and showing visible to
> users either on the tables or anywhere visible), it takes the user to the menu of that
> venue, then if ask table is enabled for a venue then it pops up the table number to the
> user. because not all venues uses tables and also i want each one venue to have its own
> qr code and not per table please, the qrcodes should be venue-level, so the owner just
> prints same qr code multiple times and places them on strategic areas of the venue like
> tables for bar and restaurants, walls for basketball courts, reception desk for hotels."

The agreed flow (client chose option A2): the table answer is just recorded on the order.
The order is placed against the venue + the chosen table label; staff see the table on the
ticket. No per-table QR, no per-table session requirement.

What changed:

- Migration `20261235000000_venue_qr.sql` (applied with a backup taken first):
  `venues.qr_token` (32 hex, unique, default), backfilled from each venue's lowest-sorted
  service point token so a sticker already printed keeps working; a venue with no points
  gets a fresh token. `service_points.qr_token` is kept as a legacy token.
- `lib/venues.ts`: `venueQrUrl()` (same `/<slug>/t/<token>` shape); `servicePointUrl()`
  marked deprecated.
- `lib/customer-menu.ts`: `loadQrScanMenu()` resolves a venue token (or a legacy table
  token -> its venue + that table), returns the venue's tables, the chosen table, and
  `needsTable`.
- `app/t/[token]/page.tsx` + `ask-table-dialog.tsx`: the venue menu renders behind a
  "Which table are you at?" dialog when the venue asks; choosing navigates to `?table=`.
- `lib/place-order.ts`: `servicePointId?` on the request; the venue is resolved from the
  token; the chosen table is validated against the venue; when the venue asks and no table
  is given the server refuses; a venue-level order creates no session.
- Console `/console/venues`: ONE QR per venue (URL, Copy, Test, Print, Regenerate) plus a
  venue Open/Closed toggle; the per-table QR UI is removed. Print sheet: one sticker per
  venue. `regenerateQrAction` now regenerates the venue token; `setVenueOpenAction` added.
- Venue page `/<slug>/v/<venue-slug>`: the table picker is replaced by a "Start an order"
  button to the venue QR URL. A venue with no tables is orderable.
- Docs: requirements.md FR-015, FR-016, FR-009a, FR-020d, FR-022 rewritten; D13 added;
  design.md, gap-audit.md, milestones.md updated.

Verification run 2026-12-24:

- `npm run typecheck` - clean
- `npm run test` - 41 files, 706 unit tests passed (incl. 4 new venueQrUrl tests)
- `npm run test:db -- tests/db/landing-page.test.ts` - 7 passed
- `npm run test:db -- tests/db/ordering-loop.test.ts` - 23 passed
- `npm run test:db -- tests/db/m6-status-board.test.ts tests/db/m6-order-events-cascade.test.ts tests/db/m6-push-delivery.test.ts` - 14 passed
- `npm run test:db -- tests/db/schema.test.ts tests/db/staff-order.test.ts` - 17 passed
- `npm run build:only` - succeeded
- `npm run test:e2e` - 2 passed (scan venue QR -> ask-table dialog -> cart -> Paystack stub
  -> board -> status page -> offline replay)

Evidence tally for the venue QR change:

```
passed: 8 - failed: 0 - blocked: 0
```

