# M1 Verification — Foundation

- **Requirement IDs:** FR-001, NFR-004, NFR-010
- **Environment:** local (production build, `next start` on port 3100)
- **Browser(s):** none required — this milestone has no UI; verified over HTTP
- **Date:** 2026-12-11

## Tally

```
passed: 42 · failed: 0 · blocked: 0
```

Unit and integration tests: 42 passed. HTTP checks below are reported separately
and are not counted in the test tally.

## Results

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | `npm test` — money module | unit | commission, totals, reserve, formatting all exact | 35 passed | passed |
| 2 | `npm test` — env validation | unit | missing/malformed config reported by name only | 7 passed | passed |
| 3 | `npm run typecheck` | static | no type errors | clean, exit 0 | passed |
| 4 | `npm run build` | build | production build succeeds on Node 24 | succeeded, 2 routes | passed |
| 5 | `npm audit` | security | no known vulnerabilities | found 0 vulnerabilities | passed |
| 6 | `GET /api/health` | api | HTTP 200 with runtime and config report | HTTP 200, `status: ok` | passed |

## HTTP evidence

Production build served with `next start`, then requested over real HTTP:

```
HTTP 200
{"status":"ok","service":"vhm-orders",
 "runtime":{"node":"v24.22.3","environment":"local"},
 "checks":{"configuration":"ok"},
 "issues":[],
 "configured":{"NEXT_PUBLIC_SUPABASE_URL":false,
   "NEXT_PUBLIC_SUPABASE_ANON_KEY":false,
   "SUPABASE_SERVICE_ROLE_KEY":false,
   "PLATFORM_BASE_DOMAIN":false,
   "PAYSTACK_SECRET_KEY":false,
   "PAYSTACK_WEBHOOK_SECRET":false,
   "CRON_SECRET":false}}
```

The `configured` flags are all `false` because M1 does not yet require Supabase or
Paystack. That is the expected state, not a failure. The presence report confirms
the endpoint exposes names only — no values appear in the response.

## Security findings during this milestone

`npm install` initially pinned Next.js 15.5.4, which `npm audit` reported as
**critical**: 22 advisories including *"Middleware / Proxy bypass through dynamic
route parameter injection"* and *"Middleware / Proxy bypass in App Router via
segment-prefetch routes"*.

That is not a generic nuisance warning for this product. Tenant isolation is
enforced in middleware; a middleware bypass is a cross-tenant data breach. The pin
was moved to **Next.js 16.5.1** (the first release above the affected range
`<=16.3.0`) and Vitest to **5.1.2** to clear the `tinypool` prototype-pollution RCE.
`npm audit` now reports **0 vulnerabilities**.

**Action recorded:** any future dependency bump must re-run `npm audit` and must
not reintroduce a Next.js version at or below 16.3.0.

## Blocked items

None.

## Evidence artefacts

| Artefact | Path |
|---|---|
| Test run output | `npm test` → 42 passed, 2 files |
| Typecheck output | `npm run typecheck` → exit 0 |
| Build output | `npm run build` → compiled successfully |
| Audit output | `npm audit` → found 0 vulnerabilities |
| HTTP response | captured above |
| Source | `lib/money.ts`, `lib/env.ts`, `app/api/health/route.ts` |

## Permitted and forbidden actions tested

| Case | Role | Expected | Observed | Status |
|---|---|---|---|---|
| Fractional kobo passed to money maths | n/a | rejected, not rounded silently | `RangeError` thrown | passed |
| Negative amount | n/a | rejected | `RangeError` thrown | passed |
| Malformed env URL | n/a | reported by key, value never echoed | asserted in test 2 | passed |
| Discount greater than subtotal | n/a | rejected, cannot pay customer | `RangeError` thrown | passed |
| Cash order commission | n/a | exactly ₦0 | ₦0 for any value | passed |

## Reproduction steps

```
cd projects/vhm-orders
$env:PATH = "$env:USERPROFILE\.config\herd\nvm\v24.22.3;$env:PATH"
npm install
npm run typecheck
npm test
npm run build
npx next start -p 3100     # then GET http://localhost:3100/api/health
```

## Root cause (if a failure exists)

No failures.

| 4 | | e2e | | | |

**Status values:** `passed` · `failed` · `blocked`

> Leave a cell blank until the test has actually been run. A prefilled `passed`
> is a fabricated result — see L-013. Delete unused rows rather than leaving an
> empty one behind.

## Blocked items

> A blocked test is not a pass. Each row must name what blocks it and who owns
> unblocking it.

| Test | Blocker | Owner | Impact |
|---|---|---|---|
| | | | |

## Evidence artefacts

| Artefact | Path |
|---|---|
| Screenshot (failure or key state) | |
| Playwright trace | |
| Console/network log | |
| Command output | |

## Permitted and forbidden actions tested

> A login success alone is not access-control evidence.

| Case | Role | Expected | Observed | Status |
|---|---|---|---|---|
| Direct URL to /admin | customer | denied | | |
| Another customer's order by ID | customer | denied, no data | | |
| Price/stock tampering in cart POST | customer | server recomputes | | |

## Reproduction steps for any failure

```
1.
2.
3.
```

## Root cause (if a failure exists)

- **Hypothesis:**
- **Evidence:**
- **Smallest fix:**
- **Regression test added:**
