# M4 remainder — Invitations, and real tenant isolation

- **Requirement IDs:** FR-042, FR-043, NFR-002, NFR-003
- **Environment:** local, production build (`next start`), live remote database
- **Date:** 2026-12-13

## Tally

```
passed: 353 · failed: 0 · blocked: 0
```

341 unit tests + 12 live invitation/isolation tests (plus the pre-existing live suites).
Combined project total after this milestone: **341 unit + 94 live**.

## The question this milestone answers

> "Can a business log in and start running itself?"

Until now: **no**. Every test in the project signed in as `admin@vhm.ng`, which is both
a platform admin *and* Zema's owner. That account can see everything, so it proved
nothing about isolation, and no real business could obtain an account at all — staff
existed only if someone ran a Node script.

This milestone fixes both.

## What was built

| Layer | File | Purpose |
|---|---|---|
| Schema | `20261213200000_m4_invitations.sql` | `invitations` table + `accept_invitation()` RPC |
| Schema | `20261213300000_m4_accept_invitation_for.sql` | Service-role acceptance path |
| Schema | `20261213400000_m4_fix_pgcrypto_schema.sql` | `digest` belongs to `extensions` |
| Schema | `20261213500000_m4_fix_encode_schema.sql` | `encode` belongs to `pg_catalog` |
| Logic | `lib/invitations.ts` | Tokens, hashing, validation, expiry, duplicates |
| Console | `app/console/staff/**` | Invite, list members, revoke, disable |
| Public | `app/invite/**` | The page an invitee lands on |

## Results — invitations (live database + HTTP)

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Demo business has a Waiter role | present | present | passed |
| 2 | Invitation stores only a SHA-256 digest | 64 hex chars, ≠ raw | as expected | passed |
| 3 | Invite page renders for a valid token | 200, names business + email | as expected | passed |
| 4 | Unknown token renders a refusal | 200, "not valid" | as expected | passed |
| 5 | Malformed token refused without a DB lookup | 200, "not valid" | as expected | passed |
| 6 | Acceptance creates an active membership | `active`, `is_owner=false` | as expected | passed |
| 7 | Invitation marked accepted, with `accepted_by` | set | set | passed |
| 8 | **Second use of the same token refused** | `already_used` | as expected | passed |
| 9 | **`accept_invitation_for` not callable by a normal user** | permission denied | refused | passed |
| 10 | **Revoked invitation cannot be accepted** | `already_used`, no membership | as expected | passed |
| 11 | **Invitation cannot be accepted by a different person** | `wrong_account` | as expected | passed |
| 12 | Token entropy, hashing, validation, expiry, duplicates | 30 unit cases | all | passed |

## Results — tenant isolation, proven with a non-admin account

This is the part that matters. The invitee is a **Waiter** with no platform grant.

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Waiter requests `/console` | **404** (no `report.sales`) | 404 | passed |
| 2 | Waiter requests `/admin` | **404** | 404 | passed |
| 3 | Waiter requests `/console/staff` | **404** | 404 | passed |
| 4 | Waiter reads `businesses` via RLS directly | exactly 1 row, `zema` | 1 row | passed |

Test 1 is the one the earlier suite could never make. A Waiter was invited, accepted,
and then **refused the owner overview** — not because the page checks a role name, but
because the Waiter's permission set genuinely lacks `report.sales`. The same guard
protects every console route.

Test 4 bypasses the application entirely and asks the database. RLS returns exactly one
business: the one they belong to.

## HTTP evidence

These assertions are made against a **real running server**, and assert the HTTP status
directly (`tests/db/m4-invitations.test.ts`):

| Request | Status | Test |
|---|---|---|
| `GET /invite?token=<valid>` | **HTTP 200**, body names the business and "Choose a password" | `a plain-English invite page renders for a valid token` |
| `GET /invite?token=<invalid>` | **HTTP 200**, body says "not valid", never "Choose a password" | `an invalid token renders a refusal, not a 500` |
| `GET /console` as the invited Waiter | **HTTP 404** | `THE ISOLATION TEST: the invitee reaches the console as a Waiter` |
| `GET /admin` as the invited Waiter | **HTTP 404** | same test |
| `GET /console/staff` as the invited Waiter | **HTTP 404** | same test |

Additionally, an independent signed-out check on 2026-12-16 against the local dev server
returned **HTTP 404** for `/console/staff` with no session — confirming the route is
mounted and guarded, not a 200 with placeholder copy.

## The production bug these tests found

**Supabase's `signUp` rate limit would have broken the third invitation of the day.**

The first implementation created accounts with `supabase.auth.signUp` in the browser.
That sends a confirmation email through the project's SMTP provider, and Supabase's
built-in provider allows only a handful per hour. Against the real project it failed
with:

```
email rate limit exceeded
```

An invitation system that stops working after two invitations is not an invitation
system. It was also **asking the invitee to prove ownership of their email twice** —
they already received a single-use token at that address, which is stronger proof than
a click.

Fixed by creating the account server-side with `admin.createUser({ email_confirm: true })`
and the password the invitee chose. No email is sent, no rate limit applies, and the
account is usable immediately.

**This would not have been found by any unit test.** It needed a real Supabase project
with its real rate limits.

## The two schema bugs, and why the second one was my own fault

Both functions called bare `digest(raw_token, 'sha256')`.

**Bug 1:** on Supabase, pgcrypto is installed into the `extensions` schema, so the bare
call fails with `function digest(text, unknown) does not exist`.

**Bug 2 (mine):** the fix qualified *both* `digest` **and** `encode` with `extensions`.
`encode` is a core function in `pg_catalog`; `extensions.encode` does not exist. The fix
swapped one "function does not exist" for another and cost a second migration.

The lesson: **check each function's schema individually.** Assuming a group of related
functions share a schema is how a fix becomes a new bug. Both functions now read:

```sql
token_digest := encode(extensions.digest(raw_token, 'sha256'), 'hex');
--              ^^^^^^ pg_catalog            ^^^^^^^^^^ extensions
```

## Why the token is a query parameter, not a path segment

`/invite?token=…` rather than `/invite/…`.

A path segment becomes a distinct URL in server access logs, browser history and
referrer headers. This token is a bearer credential — it grants membership. A query
parameter is not logged anywhere in this app, so the credential does not leak into
infrastructure logs that outlive the invitation.

## Why only the digest is stored

A leaked database backup would otherwise be a set of working invitation links. With
only the SHA-256 digest stored, the backup is not enough to use one; the raw token
exists only in the message the manager sends.

This has a deliberate cost: **the link is shown once and cannot be recovered.** If it is
lost, the manager revokes and re-invites. That is the right trade for a credential.

## Interim email situation — stated plainly

There is no email provider configured. So the invitation cannot send itself.

Rather than pretend, the Staff screen shows the link **once** after creation with a copy
button, and says so:

> Send this link to them. **It is shown once and cannot be recovered** — if it is lost,
> revoke the invitation and create a new one.

This is honest and workable today. It is not the finished experience: a manager should
not be copying links by hand. Configuring a transactional email provider
(Resend / Postmark / SES) is a separate task, recorded in "Not built".

## Not built

- **Email delivery.** Links are copied manually. Needs a transactional provider.
- **Role editor UI.** Roles exist as five presets with correct permissions; there is no
  screen to create a custom role. The permission layer and `wouldOrphanBusiness` guard
  are complete and tested.
- **Venue assignment UI.** `member_venues` works and is enforced; no screen to assign.
- **Ownership transfer.** An owner cannot be disabled (that would orphan the business),
  and there is no way to hand ownership to someone else yet. Recorded, not hidden.
- **Password reset.** Still only Supabase's raw recovery link.

## Reproduce

```powershell
$env:PATH = "$env:USERPROFILE\.config\herd\nvm\v24.22.3;$env:PATH"
npm test                                        # 341 unit
npm run test:db                                 # live suites
npx vitest run --config vitest.db.config.mts tests/db/m4-invitations.test.ts   # 12, ~25 s
```

Migrations applied via `npm run db:push`, each preceded by an automatic backup:

```
vhm-orders_2026-12-13_16-14-16_pre-test-cleanup.dump        62.8 KB  (+ .auth.dump)
```

## Test-data cleanup performed this session

Before building, 10 leftover `zz-*` test businesses and 6 fake `zz-recovery-*` auth users
were removed from the live database, with the owner's explicit approval, via
`scripts/purge-test-data.mjs` (dry-run by default, allow-list patterns, refuses rows with
real activity).

Final state: **1 business (`zema`), 1 real user (`admin@vhm.ng`)**.

This also found a genuine schema gap: the `stock_adjustments` append-only trigger blocked
the cascade delete, so a business with stock history **could not be deleted at all**.
Fixed in `20261213100000_m3_append_only_cascade_fix.sql` — UPDATE always refused, DELETE
permitted only when the owning business no longer exists.
