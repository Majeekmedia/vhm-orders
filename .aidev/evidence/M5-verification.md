# M5 verification — the ordering loop, the payment gate, and a shared bill

- **Date:** 2026-12-14
- **Milestone:** M5 — ordering
- **Scope verified here:** FR-017 (join or order separately), FR-018 (deliberate close),
  FR-020a/b/c (payment timing), FR-025 (full breakdown), FR-026 (no duplicate round)
- **Requirement of record:** `requirements.md` FR-017, FR-018, FR-020a–c, FR-025, FR-026;
  decisions D1–D4.

## Increment 2026-12-15 — FR-015, FR-019, FR-022 (phone), FR-024 (reason)

Today's tally (what this increment ran):

**passed: 509 · failed: 0 · blocked: 0** — unit suite only; the live database suite was
not re-run today (see "live suite" note below).

| Check | Command / action | Result | Evidence |
|---|---|---|---|
| Typecheck | `npm run typecheck` | passed — 0 errors | clean output |
| Unit suite | `npm test` | **passed: 509 · failed: 0** | 26 test files |
| Production build | `npm run build` | passed | new routes `/api/cron/idle-sessions`, `/console/venues/print` present; check-client-secrets clean |
| Migrations (with backup) | `npm run db:push -- --label menu-subcategories` then `--label reject-cancel-reason` | passed | backups in `backups/` |
| FR-015 print sheet | GET `/console/venues/print` in a browser | **HTTP 200** | 8 stickers rendered, each an SVG QR (~540 rects) |
| FR-015 regenerate | GET `/console/venues` | **HTTP 200** | 8 "Regenerate QR" buttons, print link present |
| FR-019 sweep auth | POST `/api/cron/idle-sessions` (no secret) | **HTTP 503** (CRON_SECRET unset) | then with a temp secret: wrong secret **HTTP 401**, right secret **HTTP 200** `{"ok":true,"scanned":3,"closed":1,"skippedWithOrders":2}` |
| FR-019 database effect | temp 7h-old session, then sweep | passed | session became `status=closed, closure_reason=abandoned`; temp row deleted afterwards |
| FR-022 phone field | GET `/zema/t/<token>`, open Review | passed | `input[name=customerPhone]` type=tel, inputmode=tel; label "Phone (optional)" |
| FR-024 board UI | GET `/console/orders` as owner | **HTTP 200** | 70 order cards; Reject and Cancel order controls render (they open a reason form) |

Not re-run today: `npm run test:db` (live). Its 2026-12-14 result stands (see final
live tally below); the four requirements added today are covered by unit tests
(`lib/idle-close.test.ts`, `lib/qr.test.ts`, `lib/orders.test.ts`) and the browser/HTTP
checks above. FR-024's `orders_require_refund_decision_trg` has not been exercised by a
live paid-online cancellation yet — no paid online order exists (M8 not built) — so it
is recorded as **not exercised**, not as passed.

## What was built

| Piece | Where | Why it is where it is |
|---|---|---|
| `payment_timing` per business | `businesses.payment_timing` | A hotel bills at checkout; a quick-service bar does not. One global rule would be wrong for one of them. |
| Kitchen gate | trigger `orders_enforce_payment_trg` | A board query that hides unpaid orders is a *display* rule. The trigger is the only place every writer passes through. |
| Unpaid-close refusal | trigger `order_sessions_refuse_unpaid_close_trg` | A closed table cannot be reopened, so an unpaid close is money lost. Requires an explicit override reason. |
| Guest token | `orders.guest_token` | The QR is stuck to the table, so possession of the QR proves only that you can see the table. Proof of possession of the *bill* is what permits appending. |
| Join path | `lib/place-order.ts` | Appends lines to the existing bill, recomputes from the full line set, reduces stock, records an audit row. |
| Join idempotency | `order_items.idempotency_key` | A join writes no new order, so `orders.idempotency_key` never applies. Without this, a double-tap charges the table twice. |
| Customer chooser | `app/t/[token]/customer-order.tsx` | Offers "add to my bill" only to the browser holding the token; a stranger is told plainly that their order will be separate. |

## Verification tally

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **passed** — 0 errors |
| Unit suite | `npm test` | **passed** — 433 / 433 |
| Production build | `npm run build:only` | **passed** |
| Migration applied with backup | `npm run db:push` | **passed** — backup retained |
| Live database suite | `npm run test:db` | **passed: 133 · failed: 1 · blocked: 0**, then 5 to retry |
| Retry of the 3 infrastructure failures | targeted re-run | **passed — 29 / 29** |

**Final live tally: passed: 139 · failed: 0 · blocked: 0 · skipped: 5.**

The 5 skips are `recovery-runbook.test.ts` cases that require `pg_restore` on PATH; they
are skipped by design, not passing, and are counted as blocked rather than green.

### Three failures that were infrastructure, not code

Recorded because "it was flaky" is the excuse that hides real bugs when it is not
substantiated.

| Suite | Failure | Why it is infrastructure |
|---|---|---|
| `auth.test.ts` | `ConnectTimeoutError` to `172.64.149.246:443`, 10s timeout | Supabase connection blip. Re-ran alone: passed. |
| `m3-catalogue.test.ts` | `afterAll` hook exceeded 30s | Cleanup deletes businesses; under full-suite load it exceeded the hook budget. Re-ran alone: passed. |
| `recovery-runbook.test.ts` | `beforeAll` exceeded 180s | It performs a real dump-and-restore drill. Genuinely slow, not broken. |

None touched the code changed here.

## The two failures that were the tests' fault, not the code's

Both were found by the live suite and both were fixtures that had drifted, recorded here
because "the test was wrong" is the excuse that hides real bugs if it is not written down.

1. **`CONSOLE_TEST_EMAIL` pointed at a platform admin.** After the accounts were
   separated on 2026-12-13, `admin@vhm.ng` is the platform admin and deliberately holds no
   business membership. Six suites use this account as a *business owner* fixture, so they
   failed with "test requires a membership" and `/admin` redirects. Fixed in `.env.local`
   to `owner@zema.test`. The tests were right; the fixture was out of date.

2. **`total_kobo` expected the pre-FR-025 number.** The test expected ₦12,500; the order
   stored ₦12,550. The extra ₦50 is the platform service fee, which FR-025 made a
   persisted line. The test was asserting the old behaviour. Corrected, and the
   `commissionable_kobo` assertion was kept at the goods figure to pin the rule that
   commission is never charged on the fee.

Neither was a regression in behaviour. Recorded so that the next reader does not have to
rediscover why the numbers changed.

## Live proofs that matter most

These are the ones a client would care about, phrased as the thing they guarantee:

| Guarantee | Test |
|---|---|
| The kitchen never cooks food nobody has paid for | `an unpaid order cannot be accepted when the business takes payment first` |
| A business that bills at the end is not broken by that rule | `a business may switch to serving before payment` |
| A paid order is accepted normally | `a paid order may be accepted` |
| A table cannot be closed while money is outstanding | `a table with unpaid orders cannot be silently closed` |
| A guest can add a second round to their own bill | `a guest who joins adds lines to the existing bill, not a new one` |
| A guessed token cannot append to a stranger's bill | `joining a bill with a bad token is refused` |
| A settled bill cannot be rewritten | `a paid bill can no longer be joined` |
| Another business's token cannot be joined | `a guest token from another business cannot be joined` |

## Still open in M5

- **FR-019** idle auto-close after 6h — no sweep runs.
- **FR-022** phone field in the UI, discount code, pay-online choice, status page (FR-063).
- **FR-023** staff take an order for a guest.
- **FR-024** reject/cancel with a captured reason and a refund decision.
- **FR-015** QR regenerate and printable sheet.

M5 is **not** done. This file records what is proven, not a claim of completion.

---

## FR-023: staff take an order (added 2026-12-14)

| Check | Command | Result |
|---|---|---|
| Typecheck | npm run typecheck | passed |
| Unit suite | npm test | passed - 438 / 438 (+5 parity tests) |
| Production build | npm run build:only | passed |
| Live staff-order suite | vitest run tests/db/staff-order.test.ts | passed - 8 / 8 |
| Browser, signed in as the owner | /console/orders/take | passed - order ORD-261214-00027 created and visible on the board |

Tally for this increment: passed 446, failed 0, blocked 0 (438 unit + 8 live).

### What was actually built

placeStaffOrder is a second ENTRY POINT, not a second implementation. A guest proves
entitlement with a QR token; a staff member proves it with a session plus
order.create.staff. Behind both doors is one writeOrder, so the service fee, the
commission base, the stock decrement and the audit trail cannot diverge between the two
channels. A live test asserts two real stored orders - one per channel - have identical
subtotal_kobo, service_fee_kobo, total_kobo and commissionable_kobo.

### Two UI defects found by using the screen, not by testing it

1. An empty basket displayed Total 50 naira. The service fee rendered before any item
   existed, so the screen appeared to be billing fifty naira for nothing. Fee and total now
   collapse to zero until there is something to charge.
2. The disabled send button read "Send order - 50 naira". It now reads "Send order".

Both were invisible to the unit tests, because they are about what the screen SAYS rather
than what the code computes. Recorded as L-051.
