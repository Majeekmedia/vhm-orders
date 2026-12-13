# VHM Orders

This project uses the **Agentic Development System**. Read these before acting.

## Working principle

Give the agent enough context to act well. Give it boundaries so it cannot act
carelessly. Require evidence before accepting its work.

## Read first

- `requirements.md` — the source of truth (must be **approved** before implementation)
- `design.md` — the technical approach and rejected alternatives
- `tasks.md` — the ordered work with verification steps
- `milestones.md` — the current slice and its definition of done
- `hosting-capability.md` — hard deployment constraints
- `steering/` — durable project rules (stack, architecture, security, testing, deployment, permissions)

## Stack profile: Next.js + React + TypeScript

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


## Non-negotiables

1. Do not invent client decisions. If something is unknown, ask.
2. Do not write application code while `requirements.md` is unapproved.
3. Only one milestone may be `in-progress`.
4. A milestone is done only when its acceptance criteria pass **and**
   `.aidev/evidence/Mn-verification.md` exists with a real tally.
5. A skipped or blocked test is **not** a pass.
6. The server is the authority for money, permissions and payment state.
7. Never commit secrets. Never fill in approval fields — a human approves.
8. Before editing, state: outcome, allowed actions, prohibited actions, evidence.

## Check your position before working

```bash
aidev status     # where are we in the lifecycle
aidev gate       # what is blocking
aidev next       # the next smallest safe task
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
