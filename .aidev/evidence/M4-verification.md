# M4 Verification — Authentication and authorisation

- **Requirement IDs:** NFR-002, NFR-003, FR-041, FR-042, FR-060
- **Environment:** local, production build (`next start`), live remote database
- **Date:** 2026-12-12

## Tally

```
passed: 271 · failed: 0 · blocked: 0
```

225 unit tests + 46 live database tests, re-run 2026-12-12 after the owner console
was added. This tally replaces an earlier one (245) that predated the console work;
the earlier figure was accurate for what existed then and is not counted twice.

## Results — MFA enforcement for platform admins

The requirements mark MFA as **required** for platform admins. A compromised super
admin is a platform-wide breach, so the requirement is enforced in **three** places,
not one:

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Password-only session reports `aal1` | integration | `session_is_aal2()` false | false | passed |
| 2 | `aal1` session cannot read the audit log | integration | zero rows or error | zero rows | passed |
| 3 | `aal1` admin **can** read their own row to bootstrap enrolment | integration | own row only | own row returned | passed |
| 4 | `aal1` admin cannot read **another** admin's row | integration | only self visible | only self | passed |
| 5 | Observation view lists admins and enrolment state | integration | boolean per admin | boolean | passed |

**Test 3 exists because of a real trap.** The restrictive RLS policy on
`platform_admins` requires `aal2`. But the enrolment page needs to confirm "you are
an admin" *before* the admin has any factor — so a naive `aal2`-only policy locks an
un-enrolled admin out permanently, unable to reach the page that would fix it. The
policy carries a narrow exception: own row, SELECT only, and only while no verified
factor exists.

### The bug this caught, which review did not

The first version of the policy queried `auth.mfa_factors` directly inside the policy
and inside the view. That table is not readable by the `authenticated` role, so both
failed closed with `permission denied for table mfa_factors` — blocking the very
bootstrap read they were meant to allow.

The policy **looked correct**. The live test failed. Fixed with a `SECURITY DEFINER`
function that answers one narrow question (`user_has_verified_factor`) and returns a
boolean, so the caller sees no rows, no factor ids and no secrets.

## Results — session and authorisation

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Signed-out visitor requests `/admin` | HTTP | refused | **HTTP 404** | passed |
| 2 | `/login` renders for a signed-out visitor | HTTP | **HTTP 200**, form present | as expected | passed |
| 3 | Provisioned storefront still public | HTTP | **HTTP 200** | `/zema` rendered | passed |
| 4 | Unknown path still refused | HTTP | **HTTP 404** | `/login/actions` 404 (GET on a server action) | passed |
| 5 | Platform admin grant confers privilege | integration | grant row present | present | passed |
| 6 | Session without a grant row is **not** admin | integration | no row, no privilege | no row | passed |
| 7 | Duplicate grant rejected | constraint | rejected | rejected | passed |
| 8 | Revoking the grant removes privilege | integration | row gone | gone | passed |
| 9 | Deleting the auth user cascades the grant away | FK cascade | no orphan row | no orphan | passed |

### Why `/admin` returns 404, not a redirect to `/login`

A redirect tells an observer that `/admin` exists and is worth attacking. A 404 to a
signed-out visitor makes an unknown path and an unauthenticated path indistinguishable
from outside. The login form is reached by knowing the URL, not by being invited to it.

## Results — rate limiting

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | First attempt not limited | unit | not limited | not limited | passed |
| 2 | 10 failed attempts block that email | unit | limited with retry window | limited | passed |
| 3 | Blocking one email does not block others on the same IP | unit | others unaffected | unaffected | passed |
| 4 | 30 failed attempts across many emails block the IP | unit | limited | limited | passed |
| 5 | Successful sign-in clears the email counter | unit | cleared | cleared | passed |
| 6 | Successful sign-in also clears the IP counter | unit | cleared | cleared | passed |
| 7 | Retry window is bounded, never a permanent lockout | unit | ≤ 900 s | ≤ 900 s | passed |

Test 4 exists because credential stuffing uses one email per attempt. An email-only
limit is defeated by rotating the address; the IP counter is what makes the limit real.

**Stated limitation:** counters are in-memory and per-instance. On serverless, an
attacker spreading requests across cold starts sees a higher effective limit than
these numbers suggest. This is documented in `lib/rate-limit.ts` with the migration
path (a table with an atomic increment, the same pattern the short-link counter uses).

## Results — venue scope data

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Venue assignment recorded | integration | created | created | passed |
| 2 | Assignment to a venue in a **different** business | trigger | rejected | rejected | passed |
| 3 | Duplicate (business, user, venue) | primary key | rejected | rejected | passed |

Test 2 matters because the policy layer trusts a venue row's existence. Without the
trigger, a bug could write a cross-tenant assignment and `lib/policy.ts` would then
correctly allow access to the wrong tenant's venue.

## Results — policy layer

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Another tenant's record | unit | **not_found**, never forbidden | `not_found` | passed |
| 2 | Another tenant, actor holds no permission | unit | `not_found`, not `forbidden` | `not_found` | passed |
| 3 | Bar-scoped waiter, restaurant order | unit | forbidden | forbidden | passed |
| 4 | Unknown permission string in a role row | unit | dropped, not trusted | dropped | passed |
| 5 | Kitchen preset has no money permission | unit | none | none | passed |

## Manual setup performed

```
$ node scripts/create-platform-admin.mjs --email admin@vhm.ng --name "VHM Platform Admin"
Looking up admin@vhm.ng …
  no auth user; creating one with a random password
  auth user        3632d36b-6168-433a-b066-92ff03b9f392
  platform_admin   granted
Done. Sign in at /login
```

Verified state afterwards:

```
admin@vhm.ng |admin: true
businesses: [{"slug":"zema","name":"Zema Global","status":"active"}]
```

**There is no in-app way to become a platform admin**, and no "first user wins"
bootstrap. Both are privilege-escalation bugs. Creating the first admin requires
shell access and the service-role key.

## Results — owner console with a real session

Every other check in this file tests a module or the database directly. These six
test the console the way a person uses it: a **real Supabase sign-in**, a **real
session cookie**, a **real `next start` server** and a **real HTTP request**. Auth is
not mocked, because a mock would only prove the mock agrees with itself.

Test file: `tests/db/console-signed-in.test.ts`

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Signed-out request to `/console` | HTTP | **HTTP 404** | 404 | passed |
| 2 | Signed-in member requests `/console` | HTTP | **HTTP 200** | 200 | passed |
| 3 | Console names the member's **actual** business | HTTP + DB | name read from `business_members` appears in HTML | matched | passed |
| 4 | Business owner requests `/admin` | HTTP | not 200 with console content | 307 → MFA challenge | passed |
| 5 | **Forged business switch** with a foreign business id | HTTP | cookie unchanged, console still shows original business | unchanged | passed |
| 6 | Legacy `/dashboard` | HTTP | 308 → `/console` | 308 | passed |

### Test 3 — the name is read independently

The test does not ask the console what business it thinks it is showing. It queries
`business_members` with the service key to learn the name, then asserts that name is
present in the served HTML. A console that rendered a hardcoded or default business
would fail this.

### Test 5 — the one that makes the cookie a preference, not a permission

The switch endpoint accepts a business id from the request body. The test posts
`00000000-0000-0000-0000-000000000999` — a business the signed-in user has no
membership in — and asserts two things: no `Set-Cookie` carries that id, and the
console afterwards still shows the original business.

If the cookie were trusted directly, a user could read another tenant's console by
editing a cookie. It is instead validated against the membership list on every
switch, and `getConsoleContext()` re-derives the business from the membership row on
every render. This is why a stale or forged cookie degrades to "no business" rather
than the wrong business.

## Results — api surface routing

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | `/api/health` resolves to the `api` surface | unit | `kind: 'api'` | `api` | passed |
| 2 | Sub-path preserved | unit | `/webhooks/paystack` | as expected | passed |
| 3 | `/api/zema` does **not** resolve a tenant | unit | no slug | none | passed |
| 4 | `/apiary-bar` still resolves as a tenant | unit | slug `apiary-bar` | as expected | passed |
| 5 | Bare `/api` resolves | unit | `kind: 'api'` | `api` | passed |

**This was a live bug, not a hypothetical one.** `/api/health` returned **404** in
the production build because `api` was a reserved slug with no surface kind, so
`resolvePath` fell through to `unknown` and the proxy refused it. It was found by
the console test above, which waits for `/api/health` before proceeding.

The consequence would have been worse later: the Paystack webhook will live under
`/api/`. A webhook that 404s is a payment that never confirms, and by then the
customer's money has already left their account.

## Corrections made during this milestone

1. **`/api/health` returned 404.** Reserved slug with no surface. Added an `api`
   surface kind, a passthrough branch in `proxy.ts`, and five tests. Caught by the
   console test, not by review.
2. **`/login` was 404-ing.** The proxy reserved `login` as a slug but had no surface
   for it, so it fell through to `unknown`. Added an `auth` surface kind and
   `AUTH_PATHS`; the reserved list still prevents any tenant claiming those names.
2. **Session refresh would have been skipped on some branches.** The proxy returned
   early from six places. Restructured so `proxy()` wraps a single
   `resolveAndRoute()` and every response passes through `refreshSession()`. Without
   this, a user whose token rotated on a 404 or a rewrite would be signed out
   silently at the next request.
3. **`member_venues` did not exist** when `lib/auth.ts` referenced it. Added the
   migration rather than leaving a query that would fail at runtime — and it needed a
   trigger, not just a table, to prevent cross-tenant assignment.

## Blocked

None.

## Not yet done

Still outstanding in M4 proper:

- **Invites and deactivation (FR-043).** Adding a staff member currently requires
  the service key. There is no invite email, no acceptance flow, no deactivate
  button.
- **Shifts (FR-044)**, **checklists and assigned tasks (FR-045–FR-047).**
- **Role editor UI.** `lib/permissions.ts` and `lib/policy.ts` are complete and
  tested, but no screen lets an owner build a custom role from checkboxes.
- Password reset flow beyond Supabase's own recovery link.

Outside M4:

- The provisioning form, branding editor and menu layouts (M2 remainder). The
  console delivered here is the prerequisite those three were waiting on.

G7 (security review) stays blocked until the payment surface exists to review.

**This milestone is not `done`.** It is substantially delivered and its delivered
parts are proven, but FR-043 through FR-047 are unbuilt. Marking it `done` would be
the false-completion failure the process exists to prevent.

## Reproduce

```powershell
$env:PATH = "$env:USERPROFILE\.config\herd\nvm\v24.22.3;$env:PATH"
npm test            # 225 unit, ~6 s
npm run test:db     # 46 live, ~170 s (spawns a real server + real session)
npm run build
npx next start -p 3130
# GET /admin    -> HTTP 404 anonymous
# GET /console  -> HTTP 404 anonymous
# GET /login    -> HTTP 200
# GET /api/health -> HTTP 200
```

### Notes for whoever runs this next

- `test:db` takes about **170 seconds**. It is not hung. It starts a real Next
  server on port 3155, signs in to real Supabase, and waits for `/api/health`
  before running. Cancelling it early yields no information.
- `admin@vhm.ng` holds **both** a platform grant and ownership of `zema`. Test 4
  accepts either 404 or a redirect to MFA for that reason, and asserts only that no
  console content is served.
- The console test's password is set out-of-band for testing. It is not a secret
  that grants production access — the account still needs an MFA factor to reach
  `/admin`.
