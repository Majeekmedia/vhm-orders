# First-business onboarding: browser test (2026-12-24)

A full end-to-end run against **production** (`order.vhm.ng`) covering the whole
journey a real first business takes - signup request through to a paid order being
served - plus every fix that came out of it.

## Result: PASS for the whole flow

Order **ORD-261224-00189** - Browser Test Kitchen, Main Restaurant - went through
every stage and the ledger/status recorded each one:

| Step | Outcome |
|---|---|
| Guest scans venue QR | menu opened on `…/browser-test-kitchen/t/1aad9d…` in **list** view (the new default, text-only) |
| Adds Jollof Rice (₦5,000) | basket shows item + **₦50 service fee** = **₦5,050** |
| Pays online | redirected to Paystack test checkout (NGN 5,050, "Test" mode) |
| Payment | Success tile → Paystack → webhook `charge.success:6894466815` |
| Order on board | `payment_status=paid`, `fulfilment_status=new` — appears in **New (1)** with a **Paid** badge |
| Staff works it | Accept → Start preparing → Mark ready → Served |
| Fulfilment log | new → accepted → preparing → ready → served |
| Guest status page | shows all five steps ticked + Payment **Paid**, ₦5,050 |

## Signup → approval → owner → menu → staff

| Step | Outcome |
|---|---|
| `/signup` request | "Browser Test Kitchen" saved with `venue_types = ["restaurant","bar"]`, venue count 2 |
| Admin approve | provisional slug `browser-test-kitchen`; 5 roles created; owner invite row `is_owner=true` |
| Owner invite email | delivered (SMTP live); the flow recorded `email_outbox signup.approved → sent` |
| Owner sets password → invite accepted | account created, membership active, is_owner |
| Owner console | venue "Main Restaurant" + QR token created, menu item "Jollof Rice" ₦5,000 |
| Staff invite | invited `majeek01@gmail.com` as **Waiter**; email arrived; account set password and joined |

## Bugs found and fixed during the run

Every one of these was hit live and fixed before moving on:

1. **Owner invite dead-end** (`app/invite/actions.ts`) — the invited owner's auth row
   existed with no password, so `createUser` failed and the page told them to sign in
   with a password they never had. Fixed: an existing never-signed-in account gets the
   chosen password. The first fix used `=== null`; Supabase's admin API OMITS those
   fields when null, so it came back `undefined` and the check was always false — now
   a falsy test. **This was what actually blocked every new owner.**
2. **Staff invitee landed on 404** (`app/console/page.tsx` + `invite` accept) — `/console`
   requires `report.sales`, which a Waiter/Kitchen/Cashier/Front Desk does not hold.
   Fixed: such a member is redirected to `/console/orders`; accept action returns a
   destination; `/console/orders` guard widened to `order.read.station`.
3. **Venues link 404** (`lib/console-links.ts`) — the orders page linked "Venues and
   QR codes" unconditionally; a Waiter (no `venue.manage`) got a 404. Added a
   page → permission map + `canOpenConsolePage(actor, href)` (fails closed) and gated
   every console cross-link with it. 4 unit tests.
4. **Dashboard content shrank to the middle** — every console page repeated its own
   `maxWidth 56rem + margin auto + padding 2rem` inside the layout's 72rem frame.
   Inner wrappers removed; frame widened to 90rem, 1.25rem gutter.
5. **Admin console had no sign-out** — added `Sign out` POST form (`/logout`) to the
   admin shell header.
6. **After paying, the guest landed on the marketing page** (`lib/place-order.ts`) —
   the Paystack callback URL was the site root. Now it is the guest's own order status
   page `/<slug>/order/<statusToken>` (public by its 128-bit token).
7. Also: admin 2FA made **opt-in** so it never blocks a fresh admin; mobile **bottom
   nav** (permission-gated); **PWA** manifest + icons; louder two-tone alert chime +
   vibration + `requireInteraction` push; `gallery` layout removed; `list` is the
   default and text-only; password show/hide toggle; min password 8.

## Test account reference (throwaway data on production)

- business: **Browser Test Kitchen** — slug `browser-test-kitchen`, now **active**
- owner: `chriswilson7850@gmail.com`
- staff: `majeek01@gmail.com` (Waiter)
- test order: `ORD-261224-00189` — paid ₦5,050 via Paystack test, `served`
- platform admin used: `order@vhm.ng`

## Known follow-ups (not blocking)

- `admin@vhm.ng` password is forgotten; `order@vhm.ng` is the working admin account.
- Supabase Auth Site URL is still `localhost:3000` (affects the "localhost" label on
  the MFA QR - harmless, worth changing to the production domain in the dashboard).
- THIS test left one real order (`ORD-261224-00189`) in `browser-test-kitchen` and the
  throwaway business + staff accounts. None of it affects real customers.
