# Pilot plan — first real business (restaurant + bar)

**Written:** 2026-12-22. **Status:** proposal, awaiting owner decision.

Goal: get the platform to the point where a real restaurant-with-a-bar business
can run day-to-day service on it, while the bigger milestones (M7/M8) keep moving.

The rule for every item below is: **a business must be able to onboard itself and run
a shift without a founder in the room.** Anything that fails that test is on the list.

---

## Where we are today (verified 2026-12-22)

- **Local `main` = `a608fe2`.** Live site `order.vhm.ng` serves a build from
  **2026-12-16** — **10 commits behind.** `git rev-list origin/main..HEAD` = 10.
  The M2/M3/M4/M6 work (signup, suspend, variants, venue menu, shifts,
  checklists, tasks, live board, status page, push sender) is **not deployed**. `/console` and
  `/signup` return 404 on the live site.
- Audit: **47 done / 5 partial / 21 missing of 73** (64%). NFRs 5/10 done.
- Live health (`order.vhm.ng/api/health`, 200): Supabase vars + `PLATFORM_BASE_DOMAIN`
  configured. `PAYSTACK_*`, `CRON_SECRET` **not set**, so idle-session sweep is disabled
  (route returns 503) and there is no online payment.
- The database has the migrations applied to `20261230000000` (local Supabase project);
  production database is the same project (`jiqkdceqjpqbgiknlqgk`).

### What actually works end-to-end today

QR code -> menu -> cart -> order -> kitchen/bar station tickets -> live board
(real-time + polling + offline queue) -> prepare/ready/serve -> customer status page ->
Web Push. Owner console: menu, variants, per-venue availability and pricing, venues and
QR print sheet, stock, staff/roles/shifts/checklists/tasks, branding, add-ons.
Tenant isolation and the permission layer are real and tested (646+ unit tests, DB tests,
2/2 Playwright E2E).

### What a real restaurant+bar would hit on day one

Ordered by how badly it blocks a pilot.

| # | Blocker | What goes wrong for the business | Where it lives |
|---|---|---|---|
| **1** | **Deployed build is 10 commits stale** | Nothing told a real business exists on the live site: `/signup` and `/console` 404, no shifts, no checklists, no live board, no status page | git push + Vercel deploy |
| **2** | **A new owner has no way to sign in** | `provisionBusiness` creates the auth user unconfirmed with **no password**. No invite/reset route exists in the app, and no email provider is configured (`email_outbox` rows are never sent). The admin message says "an invitation has been sent" — it has not | `lib/provision-business.ts:336`, `app/admin/businesses/new/actions.ts:85` |
| **3** | **No station/venue defaults a manager can edit** | `seed_default_stations` seeds Bar / Kitchen / Hotel Kitchen; there is **no console screen to rename, add or remove stations**, and no way to assign a station to a venue. A restaurant+bar needs Bar + Kitchen mapped to venues | `app/console/` has no stations screen |
| **4** | **No way to configure payment timing / service fee** | `businesses.payment_timing` and `service_fee_kobo` are only read, never written from the console. A bar that wants pay-at-completion cannot switch it | `app/console/settings` does not exist |
| **5** | **No item photos in the editor** | `menu_items.image_url` exists and the customer menu already renders it, but the `/console/menu` editor has no field to set it — photos can only be set by seed script. A restaurant's menu without photos is half the product | `app/console/menu/page.tsx` has no image field |
| **6** | **No order history / receipt view** | Board shows open tickets; there is no orders list with filters, no order detail, no receipt to show a guest or reconcile a till | `app/console/orders` is the live board only |
| **7** | **No reports** | Owner cannot see sales, cash vs online, top items, unpaid orders (FR-057/058) — the till reconciliation a restaurant does every night | M9, not started |
| **8** | **`/console/wallet` is a dead link** | Dashboard links to a route that does not exist. Any owner who taps it gets a 404 | `app/console/page.tsx:193` |
| **9** | **No email delivery at all** | Invites are copy-paste links; approvals queue into `email_outbox` with nothing sending them | no provider |
| **10** | **No reset-password flow** | An owner who forgets their password cannot recover without the founder touching Supabase | `app/login` has no forgot link |
| **11** | **Idle-session sweep disabled in production** | `CRON_SECRET` unset -> `/api/cron/idle-sessions` returns 503. Stale table sessions never auto-close after 6h | env setting |
| **12** | **No online payment** | Cash only (M8). If the business is happy cash-only for the pilot, this is acceptable — must be confirmed | M8 |

### What is explicitly NOT needed for a pilot

Bookings (M7), loyalty points (FR-054), discount codes (FR-055/056), commission,
wallets, payouts, platform metrics, accessibility/performance passes. Those stay in
the roadmap and ship while the pilot runs.

---

## The plan: Pilot Release (P0), then M7/M8

### P0 — make it usable by one real business (this is the "ready to use" gate)

Order matters; 1-4 are hard blockers.

1. **Deploy.** Push `main` (10 commits) and confirm `order.vhm.ng` serves it.
   Verify `/signup` 200, `/console` 404 signed out (guard), `/zema` 200.
   - *Done when:* live `/api/health` matches local HEAD, and `/signup` renders on the
     live domain. (I can push; Vercel builds from the push.)
2. **Owner can sign in.** Pick ONE path and build it:
   - **Preferred:** a password-set / invite-accept route for the owner (reuse the
     `/invite` accept page pattern), and have the admin button produce the link the
     owner needs, with honest copy. No email provider needed if the link is shown to the
     admin to pass on (same pattern as staff invites, which already work this way).
   - **Also:** a "Forgot password" link on `/login` that calls
     `supabase.auth.resetPasswordForEmail` — Supabase sends the email itself if SMTP is
     configured, otherwise the admin can copy the link.
   - *Done when:* a freshly provisioned owner can sign in and reach `/console` without
     the founder touching the database.
3. **Stations and venue mapping screen.** Let a manager rename/add/remove stations and
   set which station a venue's dishes route to. *Done when:* a restaurant+bar business
   can set up "Kitchen" for the restaurant venue and "Bar" for the bar venue from the
   console alone.
4. **Settings screen.** `payment_timing` (before kitchen / at completion), `service_fee_kobo`,
   timezone, currency. *Done when:* an owner can flip pay-at-completion without SQL.
5. **Item photos (URL field to start).** Add `image_url` to the menu item editor and
   render it on the customer menu. (Upload to Supabase Storage can follow; URL unblocks
   a pilot.)
6. **Orders history + order detail.** A filterable list of past orders (date, venue,
   status, payment) with a detail view / printable receipt. *Done when:* a manager can
   find yesterday's order and show the guest what was charged.
7. **Fix the dead `/console/wallet` link.** Hide it until M8 builds the page, or point it
   to a "coming soon" state. No 404s in the console.
8. **Set `CRON_SECRET`** on Vercel so idle sessions actually close.
9. **A 5-minute onboarding walkthrough** in `docs/` (and a printed one-pager for the
   owner): create venue -> add tables/QR -> add menu -> add staff -> invite -> open table
   -> take order -> close bill.

### P1 — the things a pilot will ask for in week one (build while pilot runs)

- **Reports** (FR-057/058/059): daily sales, cash vs online, top items, staff activity.
  This is the first thing an owner asks for after the first service.
- **Discount codes** (FR-055/056): small, self-contained, no money movement.
- **Email delivery** for invites / approval notices (provider + outbox sender).
- **Loyalty** (FR-054) and **bookings** (FR-051/052/053) — M7.

### P2 — money (M8), only when cash-only is no longer enough

Paystack init + signed webhook, append-only ledger, commission, wallet, payouts.
This is the highest-risk milestone and the requirement to go live is commercial
(Paystack written confirmation), not technical.

---

## Decisions received (2026-12-22)

1. **Online payment — reuse the community.vhm.ng Paystack account.** Same company
   (Village Headmaster) owns both platforms. Its `PAYSTACK_SECRET_KEY` and
   `PAYSTACK_WEBHOOK_SECRET` are already configured on `community.vhm.ng`.
   - Paystack supports **multiple webhook endpoints per account** (Developers →
     Webhook endpoints). Add a second endpoint for this app at
     `https://order.vhm.ng/api/webhooks/paystack`; events fan out to every
     subscribed endpoint. No change to the community.vhm.ng handler is needed.
   - The secret key is shared (same account), so the new endpoint verifies with the
     same `PAYSTACK_WEBHOOK_SECRET` / `x-paystack-signature` HMAC-SHA512.
   - **Must not copy the community.vhm.ng webhook code as-is**: it reads the body via
     `request.clone().text()` and trusts `status` without amount/currency checks, and the
     reference stores a mutable wallet balance. Ours must verify HMAC over the raw body,
     reconcile amount + currency against our own order, and be idempotent by event id
     (NFR-005). The pure fee maths in `lib/money.ts` is already built and tested.
2. **Email — Zoho Mail (`order@vhm.ng`).** Same provider as `community.vhm.ng`.
   - Supabase Auth supports custom SMTP: `smtp.zoho.com:465` SSL (or `smtppro.zoho.com`
     for paid orgs) with the mailbox address + an application-specific password.
     This lifts the 2-per-hour default limit to 30/hr (and can be raised via
     `rate_limit_email_sent`).
   - Supabase Auth sends its own confirmation/recovery/invite emails once SMTP is
     configured. For our own notices (signup approved/rejected), use `email_outbox`
     + a sender using the same Zoho SMTP.
   - Needs from you: the mailbox address, the SMTP host (standard vs pro), and an
     **app-specific password** (never the account password — and never paste it in chat;
     put it in `.env.local` / Vercel env vars).
3. **Venue model — confirmed as designed.** One business = landing page
   (`/zema`) + several venues, each with its **own menu and its own QR codes** leading
   to that venue's menu page. This is the existing schema:
   `business → venues → service_points (QR)`; menu library owned by the business,
   per-venue availability + price via `venue_items` (FR-013); each QR token resolves
   to a service point, whose menu is loaded with `loadMenu(businessId, venueId)`.
   What is **not yet true** and needs building for "a truly separate menu per venue":
   - **Category-level venue scoping** — today only items can be excluded per venue;
     a bar should not show the restaurant's "Mains" category at all. Need
     `venue_categories` (or a venue scope on categories) and filtering in
     `loadMenu`.
   - **A venue's page shows the business's menu unless items are excluded** — i.e.
     default is "everything at every venue". For a restaurant + bar the onboarding must
     make it easy to start a venue with a clean slate rather than 60 exclusions.
   - The **venue's own menu page** exists at `/<slug>/v/<venue-slug>` and the QR
     (`/<slug>/t/<token>`) already loads that venue's menu.
   - A **per-venue menu builder** in the console (pick venue → see only that venue's
     menu, add/remove dishes for it) is the screen a real operator expects; the
     current `/console/venue-menu` is a per-dish offered/excluded toggle across the
     whole library.
   - Station↔venue mapping is by dish/category station, not by venue; confirm whether
     the bar venue should route to the Bar station automatically (today it is per-dish
     or per-category).

## Still outstanding for me to start

- **Paystack account details**: confirm the platform may use the same Paystack
  account's keys (no new account, no split payment). Confirm the exact webhook
  endpoint URL to register: `https://order.vhm.ng/api/webhooks/paystack`.
- **Zoho password** goes into `.env.local` / Vercel env vars directly — not into chat.
- **Vercel plan** (Hobby vs Pro) — decides whether the daily payout cron exists later.
- **VAT / service charge** numbers for the first client (currently both default 0).


## Suggested sequence (what I would do next, in order)

1. Push and deploy the 10 commits; probe live routes. (30 min)
2. Build P0.2 owner sign-in + forgot password. (the real blocker)
3. Build P0.3 stations screen + P0.4 settings screen.
4. Build P0.5 item image URL + P0.6 orders history/detail + P0.7 dead link.
5. Set `CRON_SECRET`, write the onboarding walkthrough, run the full onboarding as a
   brand-new test business end to end (provision -> owner signs in -> venue -> QR ->
   menu -> staff -> order -> board -> serve -> history).
6. Hand over for the pilot; then start P1 (reports) while they use it.

## How we know it is "ready to use"

One sentence: **a business owner we have never met can go from signup approval to a
served order on their own, and then find that order again the next morning.**

Every item in P0 is there because it breaks that sentence.
