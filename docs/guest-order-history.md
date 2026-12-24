# Guest order history and the state of the customer side

Saved 2026-12-24 from a walkthrough of the console after the onboarding browser test.
Two parts: (1) what the system does today, (2) the direction the owner chose for guest
order history, and what has to be settled before it can be built.

ASCII only in this file, per the workspace rule.

---

## Part 1 - Answers given in the walkthrough (saved as written)

### 1. Who accepted and served the test order?

The owner account, `chriswilson7850@gmail.com` - not the Waiter. I signed in as the
owner to serve the order through the live board. The Waiter account
(`majeek01@gmail.com`) was only used to confirm that it lands on `/console/orders` and
that the navigation hides Venues/Menu/Staff. So the "staff accepts and serves an order"
path is still untested in a real browser.

### 2. Is the wallet working?

Yes. `/console/wallet` renders for the owner (guard `wallet.view`):

- Available NGN 4,925.00
- Held in reserve NGN 0.00
- Total owed NGN 4,925.00
- Statement: Online payment +NGN 5,050.00, Platform commission -NGN 125.00
  (the 2.5 percent commission on the NGN 5,000 order plus service fee)
- Payout is blocked with a message that the minimum is NGN 5,000.

The wallet row itself is created by the payment webhook, so it appears only after a
paid order - it is not created at signup.

### 3. Staff permissions

Two things already exist:

- Per-member overrides: `/console/staff` has a `MemberPermissionsEditor`
  (action `setMemberPermissionsAction`, table `member_permission_overrides`) that shows
  the effective permission set vs the role default and lets you add or remove individual
  permissions for that member.
- Role defaults: `/console/roles` edits what each role grants.

So the answer to "can I exclude a staff member from wallet, stock, etc." is yes -
remove those permissions on their member row, or narrow the role.

### 4. Task delegation

Yes, `/console/tasks` exists with a task assign form and a "My tasks" view, backed by the
`tasks` table (built in M4). There is also `/console/checklists` for recurring
opening/closing routines. Both are permission-gated and appear in the nav.

### 5. Guest session tracking - the model as built

Read from `lib/sessions.ts`:

- One open session per service point (partial unique index on `service_point_id` where
  status = open). A guest who orders at a table with no open session opens one; the
  session is the bill.
- If an open session already has a billable unpaid order, the next guest is shown the
  existing bill and can either join it or open a separate one.
- `guest_token` is issued to whoever opened the order and lets that guest return to
  their own bill. `status_token` is the per-order status URL.
- A settled bill is treated as closed business, so it is no longer offered for joining.
- Sessions close on settlement or staff action; an idle session is swept with
  `closure_reason = 'abandoned'`.
- There is no venue-level guest identity and no cross-device guest account. Sessions
  are per table/service point, not per person.

### The gap this exposed

A guest has no login at all today - the status page is a token URL
(`/<slug>/order/<statusToken>`), and there is nowhere for them to go back and see an
older order. A "my orders" history would need a design decision. That decision is
recorded in Part 2.

---

## Part 2 - Direction chosen: per-device guest history

Decided by the owner, 2026-12-24.

### The decision

1. **Guests do not get an account.** No guest login, no guest signup.
2. **Guest order history is per device.** The browser keeps the order status tokens it
   has seen (cookie or `localStorage`), and a "Your orders" screen reads them back so a
   guest can reopen a status page from earlier the same visit.
3. **The guest can clear it themselves.** A control on that screen wipes the stored
   history immediately.
4. **It expires on its own after 6 hours.** The stored history is dropped automatically
   (each entry carries the time it was stored, and entries older than 6 hours are not
   shown and are removed on next read).
5. **The 6-hour lifetime is stated to the guest** on the screen - the guest is told the
   history is only kept on this device and disappears after 6 hours.
6. **Signed-in customers keep their history permanently** and can open it any day.

### Why per device, not per person

- The only identity a walk-in guest has at the table is a browser that scanned the QR.
  Asking them to sign up before ordering adds a step at exactly the moment the product
  is trying to remove steps.
- A device-local list has no subscription cost, no account table, no email verification
  and no privacy footprint beyond the tokens the guest already holds.
- Six hours covers "I am still here / I am coming back later today" without turning the
  device into a permanent ledger of somebody else's ordering habits.

### IMPORTANT - two things this decision depends on, not yet in the build

Taken from `requirements.md` and the code, so nobody specks against a blank page later.

**A. There is no customer account at all yet.** `requirements.md` scope line 63-64 says
"Optional account for order history and loyalty", and the registered-customer role
line 150 says "Above, plus order history, saved details, loyalty points". The schema
has a `customers` table (`supabase/migrations/20261214000000_m5_ordering.sql:78`,
keyed by business, name/phone/email, RLS: members only) but **nothing in `app/` or
`lib/` writes to it** - `place-order.ts` writes `customer_name` and `customer_phone`
onto `orders` directly and never touches `customers`. There is no customer auth
surface: `app/` has `login`, `signup`, `invite`, `reset-password`, all of which are
staff/business-owner surfaces, and `app/t/` is entirely guest/token based.

So point 6 ("signed-in customers retain their history") is a **new feature request, not
an existing behaviour**. Building it means a customer signup/login flow separate from
staff auth, a link from orders to a customer record, and a history page behind it.
That is a milestone of its own and should be specced before it is started.

**B. The 6-hour expiry is a client-side retention rule, not a security boundary.**
Clearing the list stops the guest's browser offering an old token, but it does not stop
an order status page from opening if the token URL is still known - the status page is
authoritative from the server and must stay that way (the live status page is the
source of truth). Expiry is therefore "we stop showing it", not "we revoke access".
Worth stating in the copy so nobody thinks clearing history cancels or hides an order
from staff.

### What implementing this touches (for the next spec pass, not built yet)

- A small client-side store for the token list (name it clearly, e.g. `vhm_guest_orders`),
  each entry `{ statusToken, slug, reference, placedAt }`, written when an order is
  placed and when a status page is opened.
- Read-time filtering: drop entries older than 6 hours when reading, not on a timer, so a
  closed tab still expires.
- A `/<slug>/orders` (or similar) route that lists them and offers "Forget this history".
- Copy stating the 6-hour auto-clear on that page.
- Cross-check: is history per business slug or per browser? Per-browser is simpler and
  matches "per device"; a guest who scans a second venue the same day probably wants both.
- Consider storing in `localStorage` vs cookie. `localStorage` is simpler and no size
  pressure; a cookie would be sent to the server on every request for no benefit here.
- Test coverage: expiry boundary, clear, and a token list containing garbage or a token
  for a different business should not crash the page.

---

## Where these notes live

- This file: the walkthrough answers and the guest-history direction.
- `docs/session-summary-2026-12-24.md`: what was built that session.
- `docs/onboarding-browser-test-2026-12-24.md`: the full browser test and its 7 bugs.
- `requirements.md` "Decisions taken during the build" D17: the decision row for this.
