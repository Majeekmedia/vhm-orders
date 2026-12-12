# M2 Verification — Tenancy, provisioning and storefront

- **Requirement IDs:** FR-001, FR-002, FR-002a, FR-003, FR-004, FR-006a, FR-007,
  FR-009, FR-041, FR-042, NFR-002, NFR-003
- **Environment:** local, production build (`next start`), live remote database
- **Date:** 2026-12-12

## Tally

```
passed: 218 · failed: 0 · blocked: 0
```

199 unit tests + 19 live database tests. The end-to-end storefront check is
recorded separately below and is not counted in the tally.

## Results — authorisation (the control everything else depends on)

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Permitted action on own business | unit | allow | allow | passed |
| 2 | Same action on another tenant's record | unit | **not_found**, never forbidden | `not_found` | passed |
| 3 | Another tenant asked about with no permission at all | unit | `not_found`, not `forbidden` | `not_found` | passed |
| 4 | Permission missing from role | unit | forbidden | `forbidden` | passed |
| 5 | Bar-scoped waiter, bar order | unit | allow | allow | passed |
| 6 | Bar-scoped waiter, restaurant order | unit | forbidden | `forbidden` | passed |
| 7 | Owner bypasses venue scope | unit | allow | allow | passed |
| 8 | Non-owner with no venues assigned | unit | forbidden | `forbidden` | passed |
| 9 | Unknown permission in database row | unit | dropped, not trusted | dropped | passed |
| 10 | Kitchen preset holds no money permission | unit | none | none | passed |
| 11 | Waiter cannot read all venues | unit | `order.read.venue` only | as expected | passed |
| 12 | Saving a role that orphans `business.manage` | unit | detected | detected | passed |

Test 3 is the important one. The tenant check runs **before** the permission check,
so an unauthorised user asking about another tenant's record cannot distinguish
"exists but forbidden" from "does not exist" — both return 404.

## Results — presets and provisioning

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | Five preset roles defined | unit | Manager, Waiter, Kitchen, Cashier, Front Desk | exactly those | passed |
| 2 | Every preset permission exists | unit | no dangling name | all valid | passed |
| 3 | At least one preset holds `business.manage` | unit | yes | yes | passed |
| 4 | Reserved slug rejected | unit | rejected with reason | rejected | passed |
| 5 | Invalid email rejected | unit | rejected | rejected | passed |
| 6 | All validation problems reported at once | unit | ≥3 errors | ≥3 | passed |
| 7 | Plan step order | unit | business→roles→perms→owner→audit | as expected | passed |
| 8 | Plan throws on invalid input | unit | throws, no partial plan | threw | passed |
| 9 | New business is `pending`, not `active` | unit | pending | pending | passed |
| 10 | Plan permissions match source exactly | unit | identical to presets | identical | passed |

## Results — live database

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1–9 | Tenancy constraints (slug format, uniqueness, QR token, tenant sync, signup uniqueness, audit append-only) | integration | per M2 foundation | all passed | passed |
| 10 | New business defaults to path-canonical | integration | `canonical_kind='path'` | as expected | passed |
| 11 | `custom_domain` without host | constraint | rejected | rejected | passed |
| 12 | `canonical_host` on a path business | constraint | rejected | rejected | passed |
| 13 | Reserved short key (`admin`, `api`, `staff`, `s`) | constraint | rejected | rejected | passed |
| 14 | Non-https short target | constraint | rejected | rejected | passed |
| 15 | One active alias per key | partial index | second rejected | rejected | passed |
| 16 | Disabled alias frees its key | partial index | reuse allowed | allowed | passed |
| 17 | Atomic hit counter | function | 3 calls → 3 | 3 | passed |

## End-to-end provisioning (manual, live)

Ran `scripts/provision-business.mjs` against the remote database:

```
Provisioning "Zema Global" as /zema …
  business        6f56f55d-04e8-4f69-95a5-19293038d217
  roles           Manager, Waiter, Kitchen, Cashier, Front Desk
  permissions     60 rows
Done. Storefront: https://order.vhm.ng/zema
```

Then served the production build and requested each surface over real HTTP. Results
are HTTP status codes from `Invoke-WebRequest`:

| Path | HTTP | Body |
|---|---|---|
| `/zema` | **HTTP 200** | "Zema Global — Order online", tagline and brand rendered |
| `/does-not-exist` | **HTTP 404** | refused — slug has no active business |
| `/` | **HTTP 200** | "Village Headmaster Orders" platform landing |
| `/admin` | **HTTP 404** | reserved path, refused |

`/zema` renders the business name, its tagline and its brand colour, and the
"Powered by Village Headmaster" attribution is in the served HTML (FR-009).

**`/does-not-exist` returning HTTP 404 is the proof that matters.** The page looks
the slug up in the database; a slug with no active business is refused. Before this
milestone `/zema` returned HTTP 200 with a placeholder for *any* valid slug.

## Corrections made during this milestone

1. **`isPreset` vs `is_preset`.** The provisioning plan used camelCase and the
   column is snake_case, so role creation failed with
   `Could not find the 'isPreset' column`. Fixed by mapping at the database
   boundary, keeping the pure plan free of persistence naming.
   **The failure path was exercised for real:** the script deletes the business on
   failure, and a query confirmed `[]` left behind — no orphan business without
   roles, which would have been unadministrable.
2. **Permission-naming test was too strict.** It asserted a regex banning
   underscores, so `service_point.activate` failed. The permission is correct; the
   assertion was wrong. Rewritten to enforce "≥2 lowercase segments", which is the
   actual convention.
3. **Route conflict.** `app/(tenant)/page.tsx` and `app/page.tsx` both claim `/`.
   Path-based tenants also resolve to `/`, so there is only ever one route. The
   tenant view became a component rendered by the root page.
4. **Transient network failure** on the first provisioning attempt
   (`TypeError: fetch failed`). Retried successfully; the host answered 401 to an
   unauthenticated probe, confirming reachability. Not a code fault, recorded so a
   future reader does not chase it.

## Blocked

None.

## Not yet done in M2

- Super admin provisioning **UI** (the script works; there is no console form)
- Branding editor with preview/publish (FR-007 partially: published theme renders,
  but there is no way to edit it except the database)
- The three menu layouts (FR-008)
- Signup request form and approval (FR-005, FR-006)
- No authentication, so every surface above is public. Auth is M4.

M2 stays `in-progress` until the console exists.

## Reproduce

```powershell
$env:PATH = "$env:USERPROFILE\.config\herd\nvm\v24.22.3;$env:PATH"
npm test            # 199 unit
npm run test:db     # 19 live
npm run build
npx next start -p 3120   # then GET /zema with Host: order.vhm.ng
```
