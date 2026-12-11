---
inclusion: always
---

# Approved stack — VHM Orders

Must match `hosting-capability.md`. If they disagree, the hosting sheet wins.

## Runtime and framework

- Runtime: <!-- PHP 8.3 / Node 22.x / ... -->
- Framework: <!-- exact version -->
- Database: <!-- engine + version -->
- Frontend: <!-- Blade + Tailwind + Alpine / React / Expo -->

## Approved libraries

| Library | Version | Why |
|---|---|---|
| | | |

## Forbidden

> Each entry needs a reason. "We don't like it" is not a reason.

| Not allowed | Reason |
|---|---|
| A second backend runtime | host has no process manager |
| Floating-point money | rounding errors in totals |
| New dependency without a compatibility check | host constraints |

## Rules

- Do not introduce a new backend runtime without approval.
- Validate all untrusted input on the server.
- Enforce permissions in server-side policies or middleware.
- Add tests for security-sensitive changes.
- Never commit `.env` files, credentials or customer data.
- Every new dependency needs a stated reason and a deployment compatibility check.

## Commands

```bash
# install
# dev
# test
# lint
# build
```

> Keep this file short. Universal rules only. Put specialised rules
> (payments, reporting) in a conditional file that loads only when relevant.


<!-- from profile: nextjs-ts -->

---
inclusion: always
---

# Profile: Next.js + React + TypeScript

## Approved stack

- Node 22 LTS (confirm on host/CI)
- Next.js App Router, TypeScript strict
- Postgres (confirm version and connection limits)
- Tailwind CSS
- Playwright for end-to-end

## Rules

- TypeScript `strict: true`. No `any` without a written reason.
- Server components by default; add `"use client"` only where interaction requires it.
- **Server is the authority**: prices, permissions, stock and payment state are
  decided in server actions/route handlers, never in the client bundle.
- Validate every input at the server boundary (Zod or equivalent).
- `NEXT_PUBLIC_*` values are **public** — never put a secret behind that prefix.
- Authorise in a shared helper used by every protected route and server action.
- Money: store integer minor units or `numeric`, never `float`.
- No secret in the client bundle. Verify with a grep of `.next/` output.

## Commands

```bash
npm ci
npm run lint
npm run build
npm test
npx playwright test
```

## Deployment traps

| Trap | Check |
|---|---|
| Edge runtime lacks Node APIs | confirm which runtime each route uses |
| Serverless cold CPU limits | measure; SSR-heavy pages can exceed tight CPU ceilings |
| Connection pool exhaustion | use a pooler (PgBouncer/Hyperdrive) or limit concurrency |
| Webhook body parsing | read the raw body for signature verification |
| Cache revalidation | confirm ISR/cache behaviour for price and stock data |

## Testing

- Unit: pure pricing/validation logic.
- Integration: route handlers and server actions with a test database.
- Playwright: critical journeys, plus forbidden-path checks (`/admin` as customer).
