---
inclusion: always
---

# Security rules — VHM Orders

## Always

- Enforce authorisation **server-side** on every protected route and action.
- Validate untrusted input on the server; never trust the browser.
- Use CSRF protection on state-changing requests.
- Escape output; never insert untrusted HTML.
- Use parameterised queries or the ORM — no string-built SQL.
- Never commit secrets or customer data.
- Verify payment webhooks **server-side** (signature + amount + reference).
- Add a regression test for every security fix.
- Rate-limit login, password reset and verification endpoints.

## Never

- Rely on hidden UI for access control.
- Store money as floating point.
- Log passwords, tokens, full card data or session ids.
- Return stack traces or SQL errors to users.
- Make permanent account lockout possible (attacker can lock out a victim).
- Mark a finding `fixed+retested` without actually re-running the test.

## Object-level access (the common miss)

Every record read must check ownership, not just authentication:

```
customer requests /orders/123
  → is 123 mine?  → no → 403/404 with no data leak
```

## Secret handling

- Location:
- Rotation contact:
- If a secret is committed: rotate it, then clean history. Deleting it in a
  later commit does not remove it from history.
