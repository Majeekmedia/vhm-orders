---
inclusion: always
---

# Security rules — VHM Orders

## Always

- Resolve the tenant from the `Host` header in middleware only. Never trust a
  `business_id` from the client.
- Enforce authorisation **server-side** via `lib/policy.ts` on every protected
  route, server action and API handler.
- Validate every trust boundary with Zod: forms, query strings, webhook payloads.
- Recompute prices, totals, discounts and commission on the server. The client
  sends ids and quantities, never money.
- Escape output. Never inject untrusted HTML; branding is typed tokens only.
- Use parameterised queries. The Supabase client is fine; string-built SQL is not.
- Verify Paystack webhooks: HMAC signature over the raw body, then amount, currency
  and reference against our own record, before any state change.
- Make every state-changing request idempotent where a retry is possible.
- Rate-limit sign-in, password reset, signup requests and order creation.
- Add a regression test for every security fix.
- Log permission denials with actor, permission and target.

## Never

- Rely on hidden UI, a missing link or a rendered-only page for access control.
- Store money as floating point or `NUMERIC`.
- Log passwords, tokens, card data, session ids or a full customer phone number.
- Return stack traces or SQL errors to a user.
- Put a session token in `localStorage`.
- Send the Supabase service-role key to the browser. A build check must fail if it
  appears in a client bundle.
- Let an attacker lock out a real user by triggering account lockout.
- Mark a finding `fixed+retested` without actually re-running the test.

## Tenant isolation (the miss that would end the product)

Every read must prove **ownership, not just authentication**:

```
manager of business A requests /manage/orders/<id belonging to business B>
  → business_id matches?  → no → 404 (not 403) with no field from B
  → the attempt is logged
```

404 rather than 403 is deliberate: 403 confirms the record exists.

## Money integrity

- `ledger_entries` is **append-only**. RLS denies `UPDATE` and `DELETE` to every
  role, including the service role. Corrections are compensating entries.
- A wallet balance is never written by a feature; it is derived from the ledger.
- Commission, gateway fee and reserve are separate lines. Never net them silently.
- A paid order that is cancelled must produce a refund entry, not a deletion.

## Secret handling

- Location: Vercel environment variables (server-side) and Supabase project
  secrets. The browser receives only the Supabase anon key and the Paystack public
  key.
- Rotation contact:
- If a secret is committed: rotate it first, then clean history. Deleting it in a
  later commit does not remove it from history.

