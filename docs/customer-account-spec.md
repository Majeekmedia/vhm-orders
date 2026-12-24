# Customer account - spec (2026-12-24)

Owner request: "we should actually build the customer account even if its just to save
their histories and personal details for now and we add the rest features later."

This is the spec before any code. It is written against what exists today, so the
limits are stated first.

ASCII only in this file, per the workspace rule.

---

## 1. What exists today

| Thing | State |
|---|---|
| Staff / owner auth | Supabase Auth + `business_members` + roles. Working. |
| Guest ordering | Token URLs. No account. Working. |
| `customers` table | Exists (`20261214000000_m5_ordering.sql:78`) - id, business_id, name, phone, email. **Nothing writes to it.** `place-order.ts` puts name/phone straight onto `orders`. |
| Customer-facing "account" | None. `lib/landing.ts` sends only business members (`/console`) or platform admins (`/admin`). |

So "customer account" is a new surface, not a switch to turn on.

## 2. What we are building now (scope of this milestone)

In: **history + saved details.**
Out (not now): loyalty points, saved cards, favourites, marketing preferences,
cross-business single sign-on, "sign in with Google".

## 3. The big design question: one account, or one per business?

A `customers` row is already keyed by `business_id`, and the same phone at two
businesses is two records by design. That stays.

But the *login* must be one account, because a single auth user cannot be split across
two Supabase Auth sessions. So:

- **One Supabase auth user per customer email** (global, not per business).
- **A `customers` row per business** that the user has ordered from, linked to the
  auth user by a new `customer_user_id uuid references auth.users (id)` column.
- The customer dashboard lists every business they have ordered from, each in its own
  card, so the per-business tenancy boundary is never crossed in a query.

Existing `customers` unique keys: phone-per-business is indexed. Add a partial unique
index on `(business_id, customer_user_id)` where not null so one auth user maps to one
customer row per business.

## 4. Data model (additive migration)

```sql
alter table customers
  add column if not exists user_id uuid references auth.users (id) on delete set null;
create unique index if not exists customers_business_user_key
  on customers (business_id, user_id) where user_id is not null;
```

No new tables for v1. `orders.customer_id` already exists and will be set on every new
order from a signed-in customer. Historical orders are matched once by phone/email at
sign-in and back-linked (a one-off update, guarded by exact match).

## 5. Auth surface (separate from staff auth)

Do **not** reuse `/login` - that is the staff/owner door and its redirect logic is
staff-only (`lib/landing.ts`). A customer has to land somewhere that is not the
console.

| Path | Purpose |
|---|---|
| `/account/signup` | Email + password + name + phone. Creates the auth user. |
| `/account/signin` | Email + password. |
| `/account` | Dashboard: saved details + "Your orders" across businesses. |
| `/account/orders` | History list, newest first. Each links to the existing public status page. |
| `/account/details` | Name, phone, email (email change is a later feature). |

Post-auth landing for a customer is `/account`. `lib/landing.ts` must learn a third
case: a signed-in user with **no** business membership and **no** admin row but with a
`customers.user_id` row lands on `/account`, not `/console` (today they would go to
`/console` and see "no business linked").

## 6. Guest-vs-account ordering

A guest may still order without signing in - nothing is forced.

After a guest order is paid, the status page shows a soft prompt:
"Keep this order and your details. Create an account."
That prompt links to `/account/signup?order=<statusToken>`; on sign-up the pending
order is attached to the new customer (matched by the status token, server-side).

A signed-in customer's checkout pre-fills name and phone from `customers`, and
`place-order.ts` sets `customer_id` on the order. The client never sends the
`customer_id`; the server resolves it from the session.

## 7. Security musts

- A customer can only read their own orders (RLS + explicit server check).
- The public status-page token stays the proof for guests; the signed-in check is an
  *addition*, not a replacement.
- No customer field is ever trusted from the client to grant access to another
  business's data.
- Sign-up must not reveal whether an email already exists (same message either way),
  exactly like the staff auth rule.
- Rate-limit sign-in per email + IP, same primitive as the staff form
  (`lib/rate-limit.ts`).
- Password reset reuses the existing `/forgot-password` + `/reset-password` flow, but
  the landing after reset must resolve to `/account` for customers.

## 8. The per-device guest history (from the earlier decision)

The `localStorage` order list already agreed (6-hour expiry, clearable) still exists for
guests. When the same browser signs in as a customer, the two must not be confused:

- Guest list = `localStorage` tokens, 6-hour expiry.
- Account history = server rows, permanent.
- A signed-in customer sees the account history; the guest list is hidden.
- On first sign-in on that device, any local tokens are offered (not silently merged)
  to be imported.

## 9. Acceptance criteria (definition of done)

- AC-1: A person can create a customer account with email + password, name and phone,
  sign in, and see an empty "Your orders".
- AC-2: After signing in and placing a paid order through the menu, the order appears
  in `/account/orders` across a page reload and after signing out and back in.
- AC-3: A guest order placed before signing up, then signing up with the same email,
  is linked to the account (only when the status token matches).
- AC-4: A customer cannot see another customer's orders - verified with two accounts.
- AC-5: A staff/owner account cannot use the customer pages to see anything outside
  their own customer rows (and vice versa - a customer account that is not a business
  member goes to `/account`, not `/console`).
- AC-6: `/forgot-password` works for a customer and lands them back on `/account`.
- AC-7: The guest per-device history still works and is cleared after 6 hours.
- AC-8: A new customer sees the "Email not verified" notice on `/account`; after
  clicking the emailed link the notice is gone and the auth user has
  `email_confirmed_at` set. The link is single use and expires.
- AC-9: Ordering works for an unverified customer (the notice does not block).

## 10. Order of work (small, shippable steps)

1. Migration: `customers.user_id` + unique index, and `email_verifications` (sibling of
   `password_resets`). Backup first (the standard `npm run db:push -- --label ...`).
2. `lib/customer-auth.ts` (pure: validation, same-shape error messages) + tests;
   `lib/email-verification.ts` (token/digest/expiry, same shape as password reset).
3. `/account/signup`, `/account/signin`, `/account` shell (reuse `AuthShell` visuals).
4. `lib/landing.ts` third case + `resolveCustomerLandingFor`.
5. Link orders to customers in `place-order.ts` + back-link on sign-up.
6. `/account/orders` and `/account/details`.
7. The unverified notice on `/account` + send/resend verification email +
   `/account/verify?token=...`.
8. Guest prompt after payment + per-device history store.
9. Browser test with two customer accounts + a staff account (AC-4, AC-5, AC-8, AC-9).

## 11. Decisions taken (answered by the owner 2026-12-24)

- **Q1 -> no public directory.** A customer sees only the businesses they have
  actually ordered from. There is no directory to browse, and an account cannot
  open another business's orders by guessing a slug.
- **Q2 -> name + phone are required at `/account/signup`.** Guest checkout still
  allows ordering without an account, but creating an account asks for the saved
  details the account exists to keep.
- **Q3 -> the account is usable immediately, unverified.** No blocking verification
  step on sign-up. The dashboard shows an **"Email not verified" notice** until the
  customer verifies, with a button to resend the link. Verification is a soft state,
  not a gate: ordering and history work before it.

### How the unverified notice works

- The account is created with Supabase Auth `email_confirmed_at = null` (normal
  sign-up). Nothing blocks on it.
- `/account` checks the auth user's verification state and renders the notice when
  unverified: "Verify your email so we can send receipts and account recovery to the
  right address." with a "Resend verification email" button.
- Sending the email uses a token table shaped like `password_resets` (digest only,
  single use, one open per email). It is **not** a Supabase recovery link - same
  reason: no `/auth/callback` route exists in this app. Clicking the link hits
  `/account/verify?token=...` which marks it used and sets `email_confirmed_at`
  through `auth.admin.updateUserById`.
- Verifying is optional; the notice stays until it is done or the customer ignores
  it. A verified customer no longer sees the notice.
- Adding this is additive: one `email_verifications` table (a sibling of
  `password_resets`), no change to `customers` beyond the `user_id` column in the
  migration already planned.
