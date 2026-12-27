# Console back-links, role-switch landing, and owner/staff two-factor

- **Date:** 2026-12-27
- **Trigger:** two client reports after Alex set up Dora's bar:
  1. "the staff dashboard still shows 'Back to console' and 'Take an order' links ...
     clicking 'Back to console' still doesn't load anywhere - feels buggy"
  2. "Blessing isn't getting the new Bartender role; switching her role is not working"
  3. plus: add two-factor for owner and staff accounts, off by default, switchable on.

## 1. The dead "Back to console" link

**Cause (two faults, both confirmed against live data on production):**

- `CONSOLE_LINK_REQUIREMENTS['/console']` listed `order.read.venue`. A Waiter holds
  that, so `canOpenConsolePage(actor, '/console')` was **true** and the orders board
  rendered "← Back to console". But `/console` only shows a dashboard to `report.sales`;
  a shift worker is redirected straight back to `/console/orders` — the page they were
  already on. The link appeared to do nothing.
- Every other console page rendered its Back link **ungated**, so the same mismatch
  existed everywhere it was reached.

**Fix:** `lib/console-links.ts` gains `consoleHomeHref(actor)` / `consoleHomeLabel(actor)`
and a `member: true` rule for pages every member may open. A new
`app/console/back-link.tsx` (`ConsoleBackLink`) renders the back link to the member's
real home — `/console` for someone who can see the dashboard, `/console/orders` for a
worker, else `/console/tasks` — and renders **nothing** when that home is the page
already open. All 17 console pages now use it.

The "Take an order" link stays, gated on `order.create.staff` (FR-023); on mobile the
bottom tab bar already offers it too.

## 2. "Switching Blessing's role is not working"

The switch itself works: reproduced on production with a throwaway tenant copying
Dora's bar's exact role rows, Blessing moved Waiter → Bartender and the row updated.
What Alex hit is what happens **after** the switch.

Alex created the Bartender role by hand with six permissions — `booking.read`,
`menu.read`, `order.prepare`, `order.serve`, `service_point.activate`, `stock.read` —
**no `order.read.*`**. The moment Blessing held that role:

- `/console` (every member's landing page) has no dashboard (`report.sales`) and no
  board permission → it called `notFound()`, a **404**.
- `/console/orders` is guarded on `order.read.*` → also **404**.

So the "switch" appeared to have broken her login. (Verified: a member on a role with
no `order.read.*` gets 404 on both pages.)

**Fix (no new surface, smaller and safer):**

- `app/console/page.tsx`: a member whose role opens no console page sees a real
  explanation ("Your role has no console pages yet", naming the fix in Roles and
  permissions) instead of a 404. A member whose role can work the board is redirected
  to `/console/orders` as before.
- No data loss: nothing operational stores `role_id` (orders, tasks, venues, shifts are
  keyed by user/venue, not role), so a role switch moves only permissions. The existing
  `setMemberRoleAction` also clears that person's per-person overrides, as documented
  in `docs/role-assignment-flow.md`.

**For Alex right now:** give the Bartender role `order.read.station` (and assign
Blessing to the Bar station) or `order.read.venue` — then switch her to it. No data is
lost either way.

## 3. Two-factor authentication for owners and staff (off by default)

Client decision 2026-12-27. Customer accounts are excluded.

- **Rules** (`lib/mfa.ts`): `consoleMfaRequired()` = has a verified factor
  (`mfaApplies`) **and** the session is still `aal1`. `verifiedTotpFactors()` counts
  only `verified` TOTP factors, so a half-finished enrolment is not "on".
- **Gate** (`getConsoleContext` in `lib/console-context.ts`): every console page, action
  and JSON route resolves context here, so the redirect to `/console/mfa/challenge` is
  applied once, centrally. `getConsoleContext({ allowPendingMfa: true })` is used only by
  the challenge page, the security page and the console layout (so they do not loop).
- **Security page** `app/console/security`: turn TOTP on/off via Supabase (same
  two-call enrol/verify flow as the admin MFA screens), reachable by every member.
  Header link "Security" added; `/console/security` and `/console/mfa/challenge`
  registered as `member: true` in the link map.
- **Challenge page** `app/console/mfa/challenge`: verifies the code and pushes to
  `/console`.
- Uses `createBrowserClient` from `@supabase/ssr` (the cookie session the server reads),
  not `lib/supabase-browser` — a first attempt with the localStorage client could not
  see the session and never started enrolment (caught by browser verification).

## Verification (actually run)

- `tsc --noEmit` clean; `npm run build` clean; `npm run test` 849 passed (52 files:
  new tests in `lib/mfa.test.ts` and `lib/console-links.test.ts`).
- New DB test `tests/db/console-mfa.test.ts` (4 passed, throwaway tenant): 2FA off by
  default; a verified factor redirects an aal1 session on `/console`, `/console/orders`
  and `/console/tasks` to `/console/mfa/challenge` while the challenge and security
  pages stay 200; completing the challenge restores access; a role with no console
  permission shows the explanation (200, not 404); a board role is redirected to
  `/console/orders`.
- Production browser (Playwright, throwaway tenant, cleaned up): role switch works
  ("Moved to “Bartender”"); Security link in header; security page shows "Turn on
  two-factor"; enrolment QR renders, code verifies, "Two-factor is on"; a fresh sign-in
  lands on `/console/mfa/challenge`; a staff member without 2FA still lands on
  `/console/orders`; a member on a role with no `order.read.*` sees the explanation.

## Commits

- `bc29d54` nav fix + role-switch landing + console 2FA (gate, pages, header link)
- `0546e50` 2FA components use the cookie-aware Supabase client; DB test boundary retry
- `4fc1466` remove temporary verification script
