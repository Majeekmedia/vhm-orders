# M8 — Money: payment, ledger, commission, wallet, payout

- **Milestone:** M8
- **Status:** in-progress (skeleton built and tested; sandbox payment not yet exercised)
- **Requirements:** FR-027, FR-028, FR-029, FR-030, FR-031, FR-031a, FR-032,
  FR-033, FR-034, FR-035, FR-036
- **Started:** 2026-12-22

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
| `lib/ledger.ts` | Pure: `deriveWalletBalance`, `planOnlinePayment`, `checkPayoutAllowed`, `holdsDueForRelease`, `planReserveRelease` |
| `lib/ledger.test.ts` | 25 tests: AC-004 sum, AC-003 cash, commission cap/tier, gateway fee platform-only, negative margin, payout floor, reserve release |
| `lib/paystack.ts` | Signature verification (both `x-paystack-signature` and `Paystack-Signature`), `webhookEventId`, `reconcileChargeSuccess`, `initializeTransaction`, `initiateTransfer` |
| `lib/paystack.test.ts` | 22 tests: valid/tampered/wrong-secret signatures, replay window, duplicate event id, amount/currency quarantine |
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
| `npm run test` (unit) | **699 passed** (41 files), including 25 ledger + 22 paystack + 7 gap-audit |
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

## Requirement inconsistencies found (recorded, not silently picked)

1. **FR-034's acceptance arithmetic does not add up.** It says a ₦10,000 payment
   leaves "₦9,250 available and ₦462.50 held in reserve". But ₦9,250 + ₦462.50
   = ₦9,712.50, not ₦10,000, and FR-031 says the business keeps ₦9,500 (₦10,000 −
   ₦500 commission). The **rules** were implemented (5% reserve of the paid amount,
   7-day hold, commission 5%/2.5% capped ₦2,000, gateway fee platform-side). **The
   numbers in the example need the client to confirm.**
2. **FR-030's acceptance contradicts its behaviour text.** Behaviour says progressive
   (5% of first ₦20,000 + 2.5% above, capped ₦2,000), which gives **₦1,750** on
   ₦50,000. The acceptance line says "₦50,000 → ₦2,000 (cap applied, not ₦2,500)" —
   ₦2,500 would be a flat 5% on the whole order. `lib/money.ts` implements the
   behaviour text and is pinned by `lib/money.test.ts`; the ledger test asserts the
   same. **Needs client confirmation.**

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
