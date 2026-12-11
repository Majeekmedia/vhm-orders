---
inclusion: always
---

# Approved stack — VHM Orders

Must match `hosting-capability.md`. If they disagree, the hosting sheet wins.

## Runtime and framework

- Runtime: Node.js 24.x LTS (the local machine is on 22.14.0 and must be upgraded)
- Framework: Next.js 15+ App Router, React 19, TypeScript **strict**
- Database: PostgreSQL 15+ on Supabase, accessed through the connection pooler
- Frontend: React Server Components + Tailwind CSS; no separate SPA
- Auth: Supabase Auth (GoTrue) with `@supabase/ssr` cookie sessions
- Payments: Paystack (transactions, webhooks, transfers)
- Realtime: Supabase Realtime, with 10-second polling as fallback
- Validation: Zod at every trust boundary
- Tests: Vitest for units and integration, Playwright for the critical journeys

## Approved libraries

| Library | Version | Why |
|---|---|---|
| `next` | 15.x | Framework, per hosting capability |
| `react` / `react-dom` | 19.x | Ships with Next 15 |
| `@supabase/supabase-js` | 2.x | Auth, Postgres, Realtime, Storage in one client |
| `@supabase/ssr` | current | Cookie-based sessions that survive server rendering |
| `zod` | 3.x | One schema validates the same shape on client and server |
| `tailwindcss` | 4.x | Styling without a component library fight |
| `vitest` | current | Fast unit tests, no DOM required for money logic |
| `@playwright/test` | current | The only way to prove SSR + redirect flows work |
| `web-push` | current | VAPID push to staff devices |

**Adding a dependency requires:** a requirement id it serves, a check that it runs
on Vercel serverless, and confirmation that it does not need a native build step.

## Forbidden

| Not allowed | Reason |
|---|---|
| Floating-point or `NUMERIC` money | Rounding drift in totals; kobo integers only |
| A second backend runtime (PHP, Python service, Express server) | The host runs Next.js functions only; no process manager |
| A self-hosted websocket server | Vercel has no persistent process; use Supabase Realtime |
| Writing to the filesystem at runtime | The Vercel filesystem is read-only and ephemeral |
| Storing prices, totals or `business_id` from the client | The client can lie; the server recomputes |
| A mutable `balance` column on `wallets` | Balances are derived from the ledger |
| `localStorage` for session tokens | Turns any XSS into account takeover |
| Arbitrary CSS or HTML injected per business | Injection surface; branding is typed tokens only |
| Prisma or another ORM over Supabase | Row-level security and typed queries already cover it; a second layer adds drift |
| jQuery, Bootstrap, or a UI kit that fights Tailwind | Conflicting styling systems |
| Long-running background jobs on the app host | No worker; use Vercel Cron |

## Rules

- Money is `BIGINT` kobo everywhere, end to end. No exceptions, including tests.
- Enforce permissions in `lib/policy.ts` on the server. A hidden button is not
  access control.
- Every tenant-scoped query filters by `business_id`, and RLS backs it up.
- Never commit `.env`, keys or customer data. `.env.example` lists names only.
- Long tasks do not belong in a request handler; use a table and a cron claim.
- Any new dependency needs a stated reason and a serverless compatibility check.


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
