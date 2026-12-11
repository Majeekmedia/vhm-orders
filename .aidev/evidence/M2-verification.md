# M2 Verification — Tenancy, provisioning and branding

- **Requirement IDs:** FR-001, FR-002, FR-003, FR-004, FR-007, FR-008, FR-009
- **Environment:** local (unit + live remote database)
- **Browser(s):** none yet — no UI in this milestone slice; verified over modules and live SQL
- **Date:** 2026-12-11

## Tally

```
passed: 135 · failed: 0 · blocked: 0
```

126 unit tests + 9 live database tests. Failures encountered while building this
milestone are recorded in "Corrections made" below; the tally is the current state.

## Results — unit tests (offline, no credentials)

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Commission, margins, gateway fee, reserve | unit | exact integer kobo | 43 passed | passed |
| 2 | Config validation reports by name only | unit | no value ever echoed | 7 passed | passed |
| 3 | Slug rules and suggestions | unit | reserved/DNS rules enforced | 38 passed | passed |
| 4 | Host → slug resolution | unit | 12 distinct refusal cases | 32 passed | passed |
| 5 | Forged tenant headers stripped | unit | host wins, client ignored | 6 passed | passed |

## Results — live database (remote Supabase project)

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Insert a business | integration | created, `pending`, ₦50 fee | as expected | passed |
| 2 | Uppercase slug rejected | constraint | DB error | rejected | passed |
| 3 | Slug shorter than 3 rejected | constraint | DB error | rejected | passed |
| 4 | Slug with leading hyphen rejected | constraint | DB error | rejected | passed |
| 5 | Duplicate slug rejected | constraint | DB error | rejected | passed |
| 6 | QR token is 32 hex chars | integration | not sequential | `/^[0-9a-f]{32}$/` | passed |
| 7 | Wrong tenant id on service point | trigger | overwritten from venue | overwritten | passed |
| 8 | One pending signup per email | index | second rejected | rejected | passed |
| 9 | Audit log UPDATE | trigger | refused for service role | refused | passed |

## Results — real HTTP with Host headers (production build, `next start`)

Each request sent a different `Host` header to a running server. This is the
evidence the gate requires for a risk-sensitive milestone: unit tests alone do not
prove the proxy is wired into the request path.

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | `zema.order.vhm.ng` | HTTP | tenant site for `zema` | `HTTP 200`, renders "zema" | passed |
| 2 | `joes-bar.order.vhm.ng` | HTTP | tenant site for `joes-bar` | `HTTP 200`, renders "joes-bar" | passed |
| 3 | `admin.order.vhm.ng` | HTTP | platform console only | `HTTP 200`, console, no tenant | passed |
| 4 | `vhm.ng` | HTTP | marketing page | `HTTP 200`, marketing copy | passed |
| 5 | `www.order.vhm.ng` | HTTP | 404 (reserved) | `HTTP 404` | passed |
| 6 | `evilorder.vhm.ng` | HTTP | 404 (suffix-match trap) | `HTTP 404` | passed |
| 7 | `a.zema.order.vhm.ng` | HTTP | 404 (nested label) | `HTTP 404` | passed |
| 8 | `community.order.vhm.ng` | HTTP | 404 (reserved) | `HTTP 404` | passed |
| 9 | `ze--ma.order.vhm.ng` | HTTP | 404 (invalid slug) | `HTTP 404` | passed |
| 10 | `123.order.vhm.ng` | HTTP | 404 (numeric only) | `HTTP 404` | passed |
| 11 | Forged `x-vhm-tenant: someone-elses-business` on `vhm.ng` | HTTP | header ignored, marketing served | `HTTP 200`, marketing, **no leak** | passed |
| 12 | `GET /api/health` | HTTP | 200, config reported by name | `HTTP 200`, Supabase `true` | passed |

Raw responses, abridged:

```
zema.order.vhm.ng        HTTP 200  Village Headmaster Orders zema This is the customer ordering site for
joes-bar.order.vhm.ng    HTTP 200  Village Headmaster Orders joes-bar This is the customer ordering site
admin.order.vhm.ng       HTTP 200  Village Headmaster Orders Village Headmaster - Platform Console Super
vhm.ng                   HTTP 200  Village Headmaster Orders QR ordering for restaurants, bars and hotels.
www.order.vhm.ng         HTTP 404
evilorder.vhm.ng         HTTP 404
a.zema.order.vhm.ng      HTTP 404
community.order.vhm.ng   HTTP 404
ze--ma.order.vhm.ng      HTTP 404
123.order.vhm.ng         HTTP 404

forged x-vhm-tenant on vhm.ng -> HTTP 200, marketing page
leaked: False
```

## Refusal cases explicitly proven in `lib/tenant.test.ts`

These are the attacks that would cause a cross-tenant data leak. Each asserts the
resolver returns `unknown`, never a tenant:

| Attempt | Result |
|---|---|
| `order.vhm.ng` (bare base domain) | unknown — no default tenant |
| `evilorder.vhm.ng` (suffix-match trap) | unknown |
| `a.zema.order.vhm.ng` (nested label) | unknown — cannot reach `zema` by prepending |
| `www.order.vhm.ng`, `api.order.vhm.ng` | unknown — reserved |
| `community.order.vhm.ng` | unknown — reserved for the property platform |
| `Zema_Bar.order.vhm.ng` | unknown — invalid characters |
| `ze--ma.order.vhm.ng` | unknown — consecutive hyphens |
| `123.order.vhm.ng` | unknown — numeric only |
| Host with a NUL byte spliced in | unknown |
| No base domain configured | unknown — fails closed, never guesses |
| Client-supplied `x-vhm-tenant: other-business` header | stripped and replaced from the resolved host |

## Corrections made during this milestone

1. **`gen_random_bytes` failed on first migration push** with
   `function gen_random_bytes(integer) does not exist`. Cause: on Supabase, pgcrypto
   is installed in the `extensions` schema, not `public`. Fixed by qualifying it as
   `extensions.gen_random_bytes`. The partial run left three tables behind; because
   every statement is `create ... if not exists`, re-running converged cleanly
   without manual cleanup.
2. **Two test assertions were wrong, not the code.** `suggestSlug('24/7')` returns
   `24-7`, which is a valid slug — my test asserted it should be invalid. The
   numeric-only rule exists to stop ID-like slugs, and a hyphen breaks that
   resemblance. Both corrected and the corrected behaviour documented in the test.
3. **`@/` alias was not resolved by Vitest**, so the header test could not import.
   Added the alias to the Vitest config rather than relaxing the import style, so
   tests import modules exactly as application code does.

## Evidence artefacts

| Artefact | Path |
|---|---|
| Tenancy migration | `supabase/migrations/20261211000000_m2_tenancy_foundation.sql` |
| Verification SQL | `supabase/verify/m2-checks.sql` |
| Live schema tests | `tests/db/schema.test.ts` |
| Unit tests | `lib/*.test.ts`, `tests/unit/*.test.ts` |

## Permitted and forbidden actions tested

| Case | Role | Expected | Observed | Status |
|---|---|---|---|---|
| Forged tenant header | any | stripped before the page sees it | replaced from host | passed |
| Unknown subdomain | none | 404, no fallback tenant | `unknown` surface | passed |
| Reserved slug `community` | none | cannot become a tenant | rejected | passed |
| Uppercase / short / hyphenated slug | none | rejected at DB level | constraint error | passed |
| Audit log UPDATE | service role | refused | trigger raises | passed |
| Service point with mismatched tenant id | service role | corrected from venue | trigger overwrote | passed |

## Not yet done in M2

This milestone slice covers **tenant resolution and the data foundation**. The
following M2 items remain and are not claimed as complete:

- Super admin provisioning UI (FR-001)
- Suspension behaviour end to end (FR-003)
- Branding editor, publish flow and the three menu layouts (FR-007, FR-008)
- The "Powered by Village Headmaster" badge in served HTML (FR-009)
- Signup request form and approval flow (FR-005, FR-006)

M2 stays `in-progress` until those are built and verified.
