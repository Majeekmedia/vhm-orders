# Customer account + reports browser test - 2026-12-25 (production)

Run on `order.vhm.ng` with the throwaway "Browser Test Kitchen" business and throwaway
customer accounts. **Nothing belonging to Dora's bar was read for mutation or
modified** - its business id was only looked up read-only to confirm it exists.

## Reports page (FR-057, FR-058, FR-059) - PASS

Signed in as the Browser Test Kitchen owner, opened Console -> Reports.

| Check | Result |
|---|---|
| Sales summary | Sales NGN 15,150.00 / 3 paid orders; Average order NGN 5,050.00; Commission paid NGN 375.00 (3 x 2.5% x NGN 5,000 - exact) |
| Payment breakdown (FR-058) | Online paid NGN 15,150.00; Cash NGN 0.00; Unpaid NGN 0.00; Refunded NGN 0.00 - separate, never merged |
| By venue (FR-057 acceptance) | Main Restaurant row NGN 15,150.00 = the consolidated total (no double counting) |
| Top items | Jollof Rice, 3 sold, NGN 15,000.00 |
| Staff activity (FR-059) | Majeek Staff: 1 accepted, 1 task done; Chris Wilson: 1 accepted - attributed from the event log |
| Filter: venue + date range | From 2026-12-24 to 2026-12-24, venue Main Restaurant -> URL carries from/to/venue, totals stay correct for the filtered set |

## Customer account acceptance criteria - PASS

| AC | What was checked | Result |
|---|---|---|
| AC-2 | Signed-in customer places a paid order, order appears in /account and /account/orders after reload and re-sign-in | PASS - ORD-261224-00191 in history, links to /account/orders/[id] |
| AC-3 | Guest order placed before signing up is linked to the new account via the order status token | PASS - guest order ORD-261225-00192 -> "Create an account" -> signup with ?order=<token> -> "Your account is ready and order ORD-261225-00192 is saved to it." History shows it |
| AC-4 | A second customer cannot see the first customer's order | PASS - second customer requesting /account/orders/<first order id> gets the 404 page |
| AC-6 | /forgot-password works for a customer and gives the neutral message | PASS - "If an account exists for that email, we have sent a password reset link to it." |
| AC-7 | Guest per-device history: 6-hour expiry, clearable | PASS - a fresh entry shows; an entry 7 hours old is hidden AND pruned from localStorage; "Clear this history" empties storage and shows the empty state |
| AC-8 | Unverified customer sees the "Email not verified" notice; verifying removes it | PASS - new account shows notice; after the email link the notice is gone and app_metadata.email_verified = true; re-using the link says "already been used" |
| AC-9 | Ordering works while unverified | PASS - unverified account reaches /account and has history; the notice does not block |

## Bug found and fixed during the AC-3 flow

`claimOrderForCustomer` ignored the name and phone given at signup and wrote the email
as the name and `''` as the phone onto the `customers` row. The account pages then used
`??` fallbacks, which treated `''` as present, so the signup phone never appeared.

Fixed in `lib/customer-accounts.ts` (claim prefers the signup name and phone) and via a
tested `firstNonEmpty` helper in `lib/customer-auth.ts` used by both account pages.
Re-checked in the browser: details now show NAME Third Customer, PHONE 08077776666, and
the per-business card shows the same. Tests added (4 for `firstNonEmpty`).

## Go-live blockers still standing (unchanged)

1. **Payments are in Paystack test mode** - the checkout shows "TEST" and the secret key
   is `sk_test`. A real customer cannot pay for real until live keys are set.
2. **Test data still in production** - Browser Test Kitchen (active, 3+ orders),
   throwaway customer accounts (customer.test / customer2.test / customer3.test), the
   test task. Not deleted without your permission.
3. **Push is not configured** - VAPID keys unset (degrades honestly; the board polls).
4. **Dora's bar is already approved and active** (created 2026-12-24 21:52): owner
   alexandrousa2@gmail.com signed in, staff Blessing added, 5 roles created. It has
   **no venues and no menu items yet** - the owner still needs to add those before
   customers can order. That is normal owner setup, not a bug.
