# M6 verification — live board, customer status page, offline queue

- **Date:** 2026-12-20
- **Milestone:** M6 — kitchen and staff boards, realtime, notifications
- **Requirements in scope:** FR-038, FR-039, FR-040, FR-053, FR-063, FR-064, FR-065
- **Status:** parked — 4 DONE, 2 PARTIAL, 1 MISSING (FR-053 blocked on M7)

## Tally from this increment (measured 2026-12-20)

**unit: passed 630 · failed 0** (37 files).

**live database suite: passed 161 · failed 0** (18 files; after one fix, see below).

Full-suite first run: passed 160 · failed 1 — the failure was `tests/db/landing-page.test.ts`
asserting the pre-redesign heading "What we offer", which the M5.6 storefront rewrite
replaced. It is a stale assertion, not an M6 regression. Fixed to assert the current CTA
("Explore Menu") and attribution ("Powered by") and re-run: **7/7 passed**. No test was
disabled or skipped.

The one blocked item is FR-053 (no bookings table until M7).

| Check | Command / action | Result | Evidence |
|---|---|---|---|
| Typecheck | `npm run typecheck` | passed — 0 errors | clean output |
| Unit suite | `npm run test` | **passed: 630 · failed: 0** (37 files) | includes `lib/order-status.test.ts`, `lib/push.test.ts`, `lib/offline-queue.test.ts` |
| Production build | `npm run build` | passed | new routes `/console/orders/board`, `/api/board/replay`, `/api/push/subscribe`, `/t/order/[token]`, `/t/order/[token]/status` present; `check-client-secrets` clean |
| Migration (with backup) | `npm run db:push` on `20261228000000_m6_status_token_push_realtime.sql` | passed | backup `backups/vhm-orders_2026-12-20_19-58-16_m6-status-token-push-realtime.dump`; `push_subscriptions` table, `orders.status_token` backfilled and unique |
| M6 database suite | `npm run test:db -- tests/db/m6-status-board.test.ts` | **passed: 7/7** | status token shape, status page render, poll reflects a status change, tenant isolation (wrong slug / unknown token 404), board JSON 404 signed out / 200 signed in, replay 401 signed out / 409 illegal / 200 legal / 409 repeat (applied once), push subscribe 404 forged / 200 staff |
| Service worker served | `GET /sw.js` | **HTTP 200** | `application/javascript` |
| Status page | `GET /zema/order/<token>` | **HTTP 200** | renders the reference and the guest-facing "Order received" label |
| Status poll | `GET /zema/order/<token>/status` | **HTTP 200** | `{"fulfilmentStatus":"new","paymentStatus":"unpaid"}` |
| Status page isolation | `GET /not-a-business/order/<token>/status`, `GET /zema/order/<32 zeros>/status` | **HTTP 404** both | probe run against dev server |
| Push subscribe validation | `POST /api/push/subscribe` `{}` | **HTTP 400** `{"error":"Invalid audience"}` | probe run against dev server |

Not run in this increment: a browser-level end-to-end pass (the flow was proven by HTTP
probes, unit tests and the database suite) and the real-device network-drop review (below).
The FR-039/FR-064 delivery assertion cannot pass until a push sender exists.

## Requirement-by-requirement

| FR | Status | What exists | What is still open |
|---|---|---|---|
| FR-038 real-time board | **DONE** | `app/console/orders/live-order-board.tsx` polls `/console/orders/board` every 5 s and subscribes to Supabase Realtime on `orders` / `order_status_events`; a new ticket id is highlighted until it leaves the board. | A visual check confirmed in a browser; the 5 s poll meets the acceptance bound, sub-second delivery is not asserted. |
| FR-039 phone alerts with sound | **PARTIAL** | In-app WebAudio chime (opt-in per device, `vhm_board_sound`); `public/sw.js`; `POST /api/push/subscribe` stores a validated staff subscription. | **No sender** — nothing dispatches a push on a new order; no VAPID key is configured. |
| FR-040 survives refresh and reconnect | **DONE** | Mount and `online` both re-read the full server queue via `loadBoard`; the poll is a safety net. | Real 60 s device-level drop not yet done by a human. |
| FR-053 bookings on boards | **MISSING** | — | Needs M7 to create the bookings tables. |
| FR-063 customer status page | **DONE** | Public `/[slug]/order/<status_token>`, 4 s poll, terminal stops polling, guest-facing labels in `lib/order-status.ts`. | — |
| FR-064 customer web push best-effort | **PARTIAL** | Opt-in on the status page authorised by the status token; honest "notifications unavailable" copy including the iPhone add-to-home-screen note; status page remains the source of truth. | **No sender** (same gap as FR-039). |
| FR-065 offline action queue | **DONE** | Pure queue in `lib/offline-queue.ts`; `live-order-board.tsx` intercepts an offline submit, persists it, and replays in order on `online` via `POST /api/board/replay` (the same `advanceOrderAction`); a 409 is reported and dropped, a 401/5xx is kept. | — |

## What was built

| Piece | Where | Why it is where it is |
|---|---|---|
| Status token | `orders.status_token` (migration) | The sequential reference is guessable; a 128-bit token is not. Unique partial index, hex shape check. |
| Shared board loader | `lib/board-loader.ts` | One function feeds the first server render and the poll JSON, so the client can replace state wholesale without a merge bug. |
| Board JSON | `app/console/orders/board/route.ts` | Authorised by the console context, returns 404 signed out — the same answer as the page. |
| Realtime as a trigger | `live-order-board.tsx` | The subscription only causes a re-poll, so a dropped event can never leave stale state; polling is authoritative. |
| Queue logic (pure) | `lib/offline-queue.ts` | Ordering and conflict handling are pure and unit-tested; storage is injected. |
| Replay endpoint | `app/api/board/replay/route.ts` | Rebuilds FormData and calls the real action — one state machine, one permission check. 401 for auth, 409 for a refusal. |
| Browser Supabase client | `lib/supabase-browser.ts` | Pulled out of `lib/supabase.ts` because that module imports `next/headers`; the production build caught the client-import of a server-only module. |

## Open

1. **Push sender** (FR-039, FR-064): wire a VAPID keypair and a dispatch step on order
   acceptance / readiness. Until then both stay PARTIAL.
2. **FR-053**: unblocked by M7.
3. **Real-device review**: a human runs the flow on a real device and network and confirms
   the reconnect banner and a deliberate network drop.
4. **End-to-end browser test**: the M5+M6 flow (scan -> order -> status page live update ->
   staff board -> reconnect -> offline accept replay) has only been proven by HTTP probes
   and unit/database tests. See the recommendation in the reply.
