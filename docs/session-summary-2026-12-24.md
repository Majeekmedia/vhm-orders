# Session summary - 2026-12-24 (email delivery + password reset + onboarding readiness)

Short version of everything in this session, so the chat does not have to be scrolled.

## What was built now

1. **Real email sending.** `nodemailer` was installed (11.1.0, 0 vulnerabilities) and a
   transport added at `lib/server-smtp.ts`:
   - reads `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`,
     `SMTP_FROM_EMAIL` from the environment (no hardcoded password - the
     community.vhm.ng reference has one; deliberately not copied);
   - pooled transport, 465 implicit TLS, timeouts, transport reset on failure;
   - never throws - returns `{ sent, error? }`.
2. **Designed templates** (`lib/email-templates.ts`): the same VHM neo-brutalist look
   as community.vhm.ng (650px card, 3px black border, hard shadow, emerald header,
   VHM yellow CTA, cream canvas, inline styles, preheader, plain-text fallback).
   Templates: owner invite, staff invite, password reset, signup received, signup
   approved, signup rejected. All user/database text is HTML-escaped.
3. **One send path** (`lib/email-notify.ts`): `notifyInvitation`, `notifyPasswordReset`,
   `notifySignupReceived`, `notifySignupApproved`, `notifySignupRejected`. Addresses are
   validated so a form cannot inject a header.
4. **Wired into the real actions**:
   - `lib/provision-business.ts` - owner invite is emailed as well as shown.
   - `app/console/staff/actions.ts` - staff invite is emailed; the UI now says honestly
     whether the email went (`emailSent`), the copy link still works either way.
   - `app/admin/actions.ts` - approve/reject now actually SEND (the old code only
     wrote an `email_outbox` row that nothing ever delivered). The outbox row is still
     written and its `status` is now set to `sent` or `failed` with `last_error`.
   - `app/signup/actions.ts` - signup request submission now sends a receipt email.
5. **Password reset flow (new)**:
   - migration `20261239000000_password_resets.sql` (APPLIED, auto-backup taken):
     `password_resets` table, digest-only, single-use, 30-minute expiry, one open
     reset per email, RLS that denies everyone except the service role.
   - `lib/password-reset.ts` (pure): token, digest, expiry, usability checks.
   - `/forgot-password` (request link; same message whether or not the account exists)
     and `/reset-password` (choose a new password; token claimed before the password is
     changed so a failure cannot leave a reusable link).
   - Both routes added to `AUTH_PATHS` and `RESERVED_PATHS` in `lib/tenant.ts`.
   - "Forgot your password?" link added on the login page.
6. **Env contract** (`lib/env.ts`) now documents all six SMTP variables.

## The blocker that WAS stopping onboarding (fixed)

When a business is provisioned, provisioning creates the owner's auth user up front
with **no password**. When that owner opened their invitation link,
`registerAndAcceptAction` called `auth.admin.createUser`, which failed with "already
exists" and told them to "sign in with your existing password" - which they never had.
**Every new owner hit a dead end.** Fixed in `app/invite/actions.ts`: if the account
already exists and has NEVER been signed into (`last_sign_in_at` and
`email_confirmed_at` both null), the password the invitee just chose is set on that
account and the invitation is accepted. An established account with a real password is
still refused, as before.

## Verified this session

- `npm run typecheck` - clean.
- `npm run test` - **740 passed** (43 files), up from 726; 14 new tests in
  `lib/email-templates.test.ts` cover templates, escaping, SMTP config parsing, and
  reset-token rules.
- `npm run build` - succeeds; `check-client-secrets` reports no server-only secret in
  the client bundle.
- `npm run db:push` applied `20261239000000_password_resets.sql` (backup retained).
- `tests/db/m4-invitations.test.ts` was 12/12 after the earlier `search_path` fix.

## What is still needed before email can actually leave the building

Set these in **Vercel (Production)** - the app reads them at runtime:

```
SMTP_HOST     smtp.zoho.com
SMTP_PORT     465
SMTP_USER     order@vhm.ng
SMTP_PASS     <Zoho app-specific password>
SMTP_FROM_NAME   Village Headmaster
SMTP_FROM_EMAIL  order@vhm.ng
```

Without them, everything still works - invitations fall back to the copyable link,
signup decisions are still recorded - but the UI says the email was not sent instead
of pretending.

## Optional next steps (not blocking onboarding)

- Super-admin SMTP settings screen (edit the values without a redeploy).
- Send a "new order" email notification (orders currently notify by push only).
- Once email is live, the copyable invite link stays as a backup - that is deliberate.

## Answer: is anything else stopping onboarding the first business?

After this session, **no code blocker found** for the owner path. Remaining
prerequisites are environmental, not code:

1. The six SMTP variables above (for email; not needed for the copyable-link invite).
2. Paystack test/live keys and the webhook endpoint registered at
   `https://order.vhm.ng/api/webhooks/paystack` (already in Vercel per the last note,
   test mode).
3. A browser test of the whole flow (next step).

## Plate of the day: list view is now text-only and the DEFAULT (commit 7f0ef9b)

Client decision, same day: many restaurants and bars never upload dish photos.

- **Before**: the default was `grid`; every layout showed a photo, and a dish without
  one showed a single-letter monogram tile. Menu without photos looked broken-ish.
- **Now**: `list` is the default layout and has **no photo at all** - name and price on
  the same line (price right-aligned, tabular), then tags and description underneath.
  Reads like the printed menu.
- `grid` (two-column photo tiles) is unchanged and still photo-forward; a dish's own
  photo, if present, is still shown in the dish detail sheet.
- **UPDATE, same day (commit 41235fa): the `gallery` layout was removed.** Client:
  "that gallery photo card looks too large" - gone from the toggle, both renderers, the
  branding editor and the icons. Only **list** and **grid** remain. Any stored `gallery`
  (or legacy `featured`) value now maps forward to `grid` via `normaliseLayout`.
- Places changed: `lib/branding.ts` (default + labels), `customer-order.tsx` (DishRow),
  `venue-view.tsx` (VenueDish), `branding-editor.tsx` (preview), `customer-menu.ts`
  (layout type), `branding.test.ts` (asserts list default).
- Verified in the browser on zema's bar QR menu: **list = 0 images across 12 rows**;
  grid = 11 images; after the gallery removal the toggle exposes only two buttons
  (`["List view","Grid view"]`); `/zema`, `/zema/v/bar` and `/` all 200.
- Note: existing businesses keep whatever layout they stored (zema has "grid" saved),
  so only a business that has not chosen a layout falls back to the new list default.
## Admin two-factor is now OPT-IN (client decision 2026-12-24)

The forced MFA gate was blocking the first onboarding (a fresh admin has no
authenticator). Changed so 2FA is voluntary:

- **An admin with NO factor enrolled is let straight in** (aal1); the console header
  shows a "Turn on two-factor" link.
- **An admin who HAS enrolled a factor must complete the challenge** - so once an
  admin switches 2FA on, it is required for them from then on (no silent downgrade).
- The rule lives in `lib/mfa.ts`: `mfaApplies(state)` (true only when nextLevel is
  aal2) and `isAssuranceSatisfied(state)`. Every gate now asks those instead of
  "always require aal2": admin console page, new-business page/action, the shared
  admin action guard, and the payouts page/action.
- `/admin/mfa/enrol` is now an optional page (has a "Not now" link back); the
  challenge page only fires when a factor exists.
- `lib/mfa.test.ts` (3 tests) pins the rule.
- Verified: typecheck, 744 unit tests, build. Both current admins
  (admin@vhm.ng, order@vhm.ng) have no verified factor, so they go straight in.

New admin account created for the onboarding test: **order@vhm.ng** granted
platform admin (user 54f00f2c-6d7d-4b03-92f4-74a297090623) via
`scripts/create-platform-admin.mjs`; password set by the user after a
`/forgot-password` reset (the app's own SMTP delivered it - confirmed by the user).
## Staff processing the order (not the owner) - browser test 2026-12-24 (late)

Owner asked to redo the order-processing test as STAFF, because real businesses have staff working orders, not owners. Two gaps were found before signing in:

1. **The Waiter had no venue assignment** (`member_venues` empty), so their board would have been empty. Fixed in the console (Staff -> Majeek Staff -> Main Restaurant -> Save venues -> 'Assigned to 1 venue(s).').
2. **The Waiter role lacks `order.prepare` and `order.ready`** (only accept + serve). Granted as per-person overrides via Staff -> Permissions (saved 2 changes, shown as 'order.prepare(added)' / 'order.ready(added)'), leaving the Waiter role itself untouched.

Then signed in AS the staff account (majeek01@gmail.com):

- Nav correctly shows only Orders / Take / Tasks / Console (no Menu, Venues, Staff).
- Fresh paid guest order ORD-261224-00190 (Jollof Rice, 5050) was on the board.
- Staff: Accept -> Start preparing -> Mark ready -> Served, all four buttons worked.
- `order_status_events`: accepted/preparing/ready/served all recorded with actor 7960cc6d... = majeek01@gmail.com.
- Guest status page then showed all 5 steps ticked and 'Served'.

Task delegation (owner -> staff):

- Owner (chriswilson7850@gmail.com) on /console/tasks assigned 'Restock the wine fridge' to Majeek Staff -> 'Task assigned.'
- `tasks` row: assigned_to 7960cc6d..., created_by b1894916... (owner), status open.
- Completing it as the staff member is the remaining check.

