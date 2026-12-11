# Inspection — VHM Orders

> Read-only baseline. Produced **before** any file was modified.
> Never echo secret values. State what you do not know.

Inspected 2026-12-11. Scope: the whole `projects/vhm-orders` directory excluding
`.git`. 25 files found, of which **0 are application code**.

## Stack

**No application stack exists on disk yet.** This project is an ADS scaffold:
Markdown documents and evidence templates only. There is no `package.json`, no
`tsconfig.json`, no `next.config.*`, no lockfile and no `node_modules`.

- Language(s): none present. Target is **TypeScript (strict)**, per
  `requirements.md` → Deployment constraints.
- Framework + version: none present. Target is **Next.js 15+ App Router**, with
  React and Tailwind. Not installed, not committed to in any config.
- Package manager + lockfile: none present. Target is **npm** (11.6.1 present)
  producing `package-lock.json`. No lockfile exists to pin anything.
- Runtime version(s) required: target **Node.js 24.x LTS**. Present on this
  machine: **Node v22.14.0, npm 11.6.1 — below target.**

The runtime gap is a blocker, not a note. Current JS tooling commonly requires
`^22.23.4 || ^24.22.1 || >=26.12.1` and 22.14.0 satisfies none of them. Because
`npm engine-strict` is false, an install will succeed and fail later at runtime —
a silent trap rather than a loud one.

## Entry points

| Entry | Path | Purpose |
|---|---|---|
| none | — | No application entry point exists: no `app/`, `pages/`, `src/`, `middleware.ts` or route file. |
| `aidev` CLI | `../../ai-dev-system/cli/bin/aidev.js` | External process tool that governs this project. **Not part of the application.** |

Nothing in this repository can be run as an application today.

## Data

- Database engine/version: **none configured.** Target is PostgreSQL 15+ via
  Supabase. No `supabase/` directory, no migrations, no seed files.
- Where connection config is read from (never the values): nothing to read. There
  is no `.env`, no `.env.example` and no config module. No credentials exist in
  the repository.
- Migrations present: **no.**
- Seeders/factories: **no.**

The data model exists only as prose in `requirements.md` (§Data and integrations)
and as a placeholder sketch in `design.md`. That sketch is the kit's generic
ecommerce example (`products`, `carts`) — **not this product's schema** — and
must not be mistaken for a decided model.

## Tests

- Test framework: **none installed.** No Vitest, Jest or Playwright config.
- Exact commands that exist: none in this project. `npm test` does not exist here.
  The ADS kit's own `npm test` lives in `ai-dev-system/` and is unrelated.
- Do they currently pass? **Not applicable — no test suite exists.** There is no
  evidence of any test running. `.aidev/evidence/M1-verification.md` exists but is
  still an unfilled template, so it is not evidence of anything.

## Deployment

- Clues found (Dockerfile, CI config, Procfile, cPanel notes, deploy scripts):
  **none.** No Dockerfile, no `.github/workflows`, no `vercel.json`, no build
  script. `.gitignore` is the scaffold default.
- Hosting assumptions the repo implies: **Vercel**, asserted in
  `requirements.md` and reconciled with `hosting-capability.md`. Two consequences
  are claimed and unverified: wildcard subdomain routing, and the absence of any
  long-running worker (so realtime must come from Supabase Realtime or polling).

  **Updated same day:** `vhm.ng` and `villageheadmaster.ng` are live and
  `community.vhm.ng` runs a production platform in this same stack (Next.js +
  Supabase + Paystack held funds + percentage commission + withdrawal payouts).
  This is the closest thing to a reference implementation for this project and
  should be read before designing the wallet and payout layer.

  **DNS verified by resolution:** `vhm.ng` nameservers are `jake.ns.cloudflare.com`
  and `ariadne.ns.cloudflare.com`. Both `vhm.ng` and `community.vhm.ng` resolve to
  Cloudflare proxy addresses (`104.21.x`, `172.67.x`), so both records are proxied
  (orange cloud) and working. Any new wildcard can therefore also be proxied, but
  the certificate behaviour for a proxied wildcard must be verified rather than
  assumed.

  **Tenant namespace decided:** tenants live at `<slug>.order.vhm.ng`, not
  `<slug>.vhm.ng`. A wildcard under the `order.` namespace cannot collide with
  `community.vhm.ng` or with any future VHM product, and avoids permanently
  reserving first-level names for tenant slugs.

## Risks already visible

- **Runtime floor.** Node 22.14.0 against a 24.x target. Must be resolved before
  the first install, or failures surface later and look unrelated to the cause.
- **The design document is a stub.** `design.md` is `status: draft` and its
  Components, Data model and Authentication sections are still scaffolding. There
  is no agreed architecture, so any code written now would be invented rather
  than derived from a decision.
- **The milestone plan describes the wrong product.** `milestones.md` M1–M7 and
  `tasks.md` T-001–T-004 are a generic ecommerce build (products, carts, customer
  accounts). They contain no tenancy, no service points, no ledger, no station
  boards. They must be rewritten against FR-001…FR-065 before implementation.
- **Hosting sheet unfilled**, so G3 cannot pass — and the design is supposed to be
  constrained by the host, not the other way round.
- **The money model rests on an unanswered question.** Q1 in `requirements.md`
  (whether Paystack permits VHM to receive customer funds and pay businesses out)
  is open and blocks the entire payment, wallet and payout build.
- **Kit template leakage.** `_extract/`, `.aidev/scaffold-requirements.bak.md` and
  the generic `design.md` sketch show scaffold defaults were never fully replaced.
  Treat every template section as unverified until rewritten.

## Uncertainties

> The agent must list what it cannot determine from the repo. These become
> questions, not guesses.

- Whether Node will be upgraded to 24.x or the project must target the current
  22.14.0 floor. This changes which dependencies are viable.
- Whether Supabase is definitively chosen or still a candidate. Nothing on disk
  commits to it.
- Whether the wildcard record for the tenant namespace is proxied or DNS-only.
  **Not yet decided** — the client asked for it to be tested once a deployment
  exists. Existing records are proxied and working.
- Whether Vercel is the real production host or a placeholder in a requirements
  document.
- Which transactional email provider will be used ("to confirm" in requirements).
- Whether the first client's four venues sit under one legal business or several.
- Whether this platform shares the `community.vhm.ng` Supabase project and its
  `packages/core` wallet logic, or stands alone. Not determinable from this repo;
  the reference implementation lives at `C:\Users\HP\Desktop\community.vhm.ng`.
