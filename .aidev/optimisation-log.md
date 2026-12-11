# Optimisation log — VHM Orders

> Raw, in-the-moment friction capture. Write entries **while building**, not
> afterwards — the detail is gone a day later.
>
> A lesson is only learned when something changed. Promote durable lessons to
> `ai-dev-system/doctrine/LESSONS.md`; keep the project-specific detail here.

## Entry format

```
### YYYY-MM-DD · <short title>
Type:     friction | false-positive | false-negative | improvement | decision
Area:     gate G? / skill <name> / template <file> / CLI / docs
Observed: what actually happened
Cost:     roughly how much time or confusion
Fix:      what we changed (or propose)
Measure:  how we will know it improved
```

## What to log

Log **friction only** — not "it worked fine".

- cost more than ~15 minutes to work around
- made you guess at what the system wanted
- a gate flagged something that felt wrong (false positive)
- a gate missed something it should have caught (false negative)
- required editing a template or skill to proceed

---

### 2026-12-11 · G5 does not strip backticks from Evidence paths

Type:     false-positive
Area:     gate G5 / CLI `aidev`
Observed: `milestones.md` had `- **Evidence:** \`.aidev/evidence/M1-verification.md\``.
          The file existed, G6 passed on it, but G5 reported
          `every "done" milestone has an evidence file on disk → M1`.
          Cause: `gateMilestone()` resolves the Evidence field as a filesystem
          path without stripping markdown code spans, so it looked for a
          directory whose name literally begins with a backtick.
Cost:     ~10 minutes of staring at a file that plainly exists.
Fix:      Project side: wrote bare paths, no backticks.
          Kit side (proposed): strip ` ` ` code spans in `md.field()` results
          before path resolution, or in `gateMilestone()` before `cfg.exists`.
Measure:  A test in `cli/test/` that asserts a backticked Evidence path passes,
          since wrapping a path in backticks is the natural markdown thing to do
          and the template itself uses `inline code` everywhere else.

### 2026-12-11 · Scaffold steering files describe Laravel for a Next.js project

Type:     false-negative
Area:     gate G4 / template `steering/*.md`
Observed: The `nextjs-ts` profile scaffold produced `steering/tech-stack.md`
          ("Runtime: PHP 8.3"), `steering/architecture.md` (Laravel folders
          `resources/`, `routes/`, `database/`) and `steering/deployment.md`
          ("document root", "what is uploaded"). All six files **passed G4**,
          because `hasSubstantiveContent()` checks whether a section is empty,
          not whether it is correct for the chosen profile.
Cost:     High risk, low immediate cost — an agent reading these would have
          written Blade templates into a Next.js app with full confidence.
Fix:      Rewrote all six steering files for the real stack.
          Kit side (proposed): profile-aware scaffolds. `nextjs-ts` must not ship
          Laravel text, and `laravel-blade` must not ship `app/` routers.
Measure:  A G4 warning that flags PHP/Laravel tokens in a `nextjs-ts` project
          and Next.js/React tokens in a `laravel-blade` project.

### 2026-12-11 · Scaffold design/milestones/tasks describe a generic ecommerce app

Type:     friction
Area:     templates `design.md`, `milestones.md`, `tasks.md`
Observed: `design.md` shipped a `products` / `carts` / `customer accounts` data
          model; `milestones.md` and `tasks.md` described the same generic shop.
          All passed G2 because the sections were non-empty and every task had a
          `Verify` step. They were simply about a different product.
Cost:     ~40 minutes rewriting three documents from scratch.
Fix:      Rewrote all three against FR-001…FR-065.
Measure:  Not automatable in general — but a `aidev spec` lint that warns when
          `design.md` entity names share no vocabulary with `requirements.md`
          would have caught it in seconds.

### 2026-12-11 · A default dependency carried an advisory that voids the architecture

Type:     false-negative
Area:     gate G3 / dependency selection
Observed: The natural pin — Next.js 15.5.4, the current 15.x — carried **22
          critical advisories**, two of them middleware/proxy bypass. Tenant
          isolation in this product is enforced in the proxy, so a proxy bypass is
          a cross-tenant data breach, not a generic nuisance CVE. Nothing in the
          kit asks for `npm audit` at any point.
Cost:     Caught early only because `npm install` happened to print a summary.
          Had it printed one less line, the pin would have shipped.
Fix:      Moved to Next 16.5.1 and Vitest 5.1.2; `npm audit` now reports zero.
          Promoted to kit lesson **L-027**.
Measure:  Recorded as an open kit item: run `npm audit` as a mandatory step in the
          first milestone and record the result in evidence, so it stops depending
          on an install log being read.

### 2026-12-12 · A build error named a rename; reading the doc beat guessing

Type:     process
Area:     CLI / framework upgrade
Observed: `next build` failed with "`middleware` is deprecated" and printed the
          migration URL. Next 16 renamed `middleware.ts` → `proxy.ts` and the
          exported function to `proxy()`; setting `runtime` in its config is now a
          build failure. Also: every page needs a root `layout.tsx`, and
          `next.config.ts` no longer accepts an `eslint` key.
Cost:     Two failed builds, but zero wrong guesses — the message contained the link.
Fix:      Fetched the official migration page before changing code. Promoted to
          kit lesson **L-028**.
Measure:  Practice, not gateable. The reminder that matters: when a build error
          names a deprecation, the error text usually contains the migration URL,
          and following it is faster than reasoning about the API.

### 2026-12-12 · The strongest guard is one that has been seen failing

Type:     improvement
Area:     `scripts/check-client-secrets.mjs`
Observed: Added a build-time check that fails the deploy if the Supabase
          service-role key reaches a client bundle. Written because `NEXT_PUBLIC_`
          is a naming convention, not a mechanism — one wrong export in a
          three-file-deep import graph publishes a key that bypasses all RLS.
Cost:     n/a
Fix:      Before trusting it, planted a fake secret directly into a built client
          chunk and confirmed `exit=1` with the file named, then restored the file
          and confirmed `exit=0`.
Measure:  A guard that has never been seen to fail is decoration. This one has now
          been watched failing on purpose, and the transcript is in the build log.



## Entries

