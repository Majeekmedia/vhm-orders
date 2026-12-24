# M8 — Money: payment, ledger, commission, wallet, payout

- **Milestone:** M8
- **Status:** in-progress (skeleton built and tested; sandbox payment not yet exercised)
- **Requirements:** FR-027, FR-028, FR-029, FR-030, FR-031, FR-031a, FR-032,
  FR-033, FR-034, FR-035, FR-036
- **Started:** 2026-12-22

## Client decision 2026-12-22 — reserve OFF, commission flat 2.5% capped ₦5,000

The two number questions raised on 2026-12-22 were settled by the client:

1. **Reserve is dropped for now.** The 5% refund reserve hold is not taken from
   customers' money. `computeReserve` defaults to 0; `planOnlinePayment` posts no
   `reserve_hold` entry when the rate is 0; migration `20261232000000` sets the
   `businesses.reserve_pct_bps` column default to 0 and resolves the existing
   businesses (all demo/test data) to 0. The mechanism remains for a business that
   opts in later.
2. **Commission is a flat 2.5%, capped at ₦5,000 per order.** Replaces the tiered
   5% of first ₦20,000 + 2.5% above, capped ₦2,000. `DEFAULT_COMMISSION` in
   `lib/money.ts` was updated (flat rate via equal tier rates; cap ₦5,000).

Consequences for the requirement numbers, updated in `requirements.md`:

- FR-030: ₦10,000 → ₦250 commission; ₦50,000 → ₦1,250; ₦500,000 → capped ₦5,000
  (cap binds at ₦200,000).
- FR-034: default — nothing held; a ₦10,000 online payment is fully available.
- FR-031a break-even moved: with a ₦50 service fee and 2.5% commission the
  platform loses money below ₦5,000 (was ₦1,429).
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
               payout refused below ₦5,000 or with held funds;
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
| `lib/ledger.test.ts` | 26 tests: AC-004 sum, AC-003 cash, flat 2.5% commission, cap ₦5,000, gateway fee platform-only, negative margin, payout floor, reserve opt-in + release |
| `lib/paystack.ts` | Signature verification (both `x-paystack-signature` and `Paystack-Signature`), `webhookEventId`, `reconcileChargeSuccess`, `initializeTransaction`, `initiateTransfer` |
| `lib/paystack.test.ts` | 26 tests: valid/tampered/wrong-secret signatures, replay window, duplicate event id, amount/currency quarantine, secret resolution |
| `lib/payment-webhook.ts` | Idempotent webhook processing: claim event → reconcile → confirm → ledger |
| `app/api/webhooks/paystack/route.ts` | Raw-body HMAC verify, 200 for every decidable outcome, 500 only when we could not persist |
| `app/api/cron/release-reserves/route.ts` | 7-day reserve release sweep, `CRON_SECRET` guarded, in `vercel.json` (daily) |
| `app/console/wallet/**` | Wallet balance (derived from ledger), statement, payout request |
| `app/admin/payouts/**` | Approve/fail payout, Paystack transfer, ledger debit/reversal |
| `tests/db/m8-money.test.ts` | 6 live DB tests: append-only, cache==ledger, AC-004, NFR-005 unique, one release per hold, aal2 policy |

## Verification — what actually ran

| Check | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm run test` (unit) | **706 passed** (41 files), including 42 money + 26 ledger + 26 paystack + 7 gap-audit |
| `npm run test:db -- tests/db/m8-money.test.ts` | **6 passed** against the live Supabase schema |
| `npm run build:only` | passed (webhook + cron routes compile) |
| Migration applied | `20261231000000_m8_money.sql`, with pre-migration backup `backups/vhm-orders_2026-12-22_12-52-04_m8-money.dump` |

## Acceptance criteria — honest state

| AC | Requirement | State |
|---|---|---|
| AC-001 | Guest orders and pays online | **PARTIAL** — code path complete; **no live Paystack sandbox run** (no sandbox keys in `.env.local`) |
| AC-003 | Cash order, zero commission | **PASS** — cash never reaches `planOnlinePayment`; unit-tested |
| AC-004 | Wallet reconciles | **PASS** — DB test proves cache == ledger sum and derived total == literal sum |
| NFR-005 | Webhooks idempotent | **PASS** — UNIQUE `(provider, event_id)` proven by DB test; replay returns `duplicate` |

## Requirement inconsistencies found — **RESOLVED by the 2026-12-22 decision**

1. **FR-034's acceptance arithmetic did not add up.** It said a ₦10,000 payment
   leaves "₦9,250 available and ₦462.50 held in reserve", which double-counted the
   gateway fee that FR-031 forbids deducting and did not sum to ₦10,000.
   **Resolved:** the client dropped the reserve for now — reserve defaults to 0, so
   a ₦10,000 payment is fully available (no hold). FR-034 rewritten accordingly.
2. **FR-030's acceptance contradicted its behaviour text** (progressive ₦1,750 vs
   "₦2,000 cap applied"). **Resolved:** the client chose a flat **2.5% capped at
   ₦5,000**; FR-030 rewritten and `lib/money.ts` updated. ₦50,000 → ₦1,250 now.

## Test-data note (data safety) — CLEANED 2026-12-22 with explicit owner approval

The first run of `tests/db/m8-money.test.ts` wrote 5 ledger entries into the **zema
demo business's wallet** (`m8test-*` and `m8rel-*` references; cached balance 900,000
kobo). The test was corrected to use a throwaway `zz-test-*` business (cleans up by
cascade).

The 5 entries were deleted on 2026-12-22 after the owner gave explicit approval:

- backup first: `backups/vhm-orders_2026-12-22_17-31-27_before-m8-test-ledger-delete.dump`
  (282 KB, 41 table-data entries; `.auth.dump` 18.9 KB, 2 entries — both verified by `pg_restore --list`)
- one transaction: assert exactly the 5 expected references (and NO other zema ledger rows),
  `ALTER TABLE ledger_entries DISABLE TRIGGER ledger_entries_append_only`, delete the 5,
  recompute `wallets.cached_balance_kobo` from the remaining ledger (0), re-enable the trigger
- verified: `remaining zema ledger rows = 0`, `zema wallet cache = 0`, trigger enabled again
- one residue remains in `webhook_events` (`m8test-event-1797944035919`, no business_id) —
  harmless, flagged to the owner

## Tally

```
passed: 8 · failed: 0 · blocked: 0
```

(passed = typecheck, 699 unit tests, 6 DB tests, build — the verification steps that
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

Evidence tally for this change:

```
passed: 5 - failed: 0 - blocked: 0
```

