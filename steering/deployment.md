---
inclusion: always
---

# Deployment — VHM Orders

Derived from `hosting-capability.md`. Do not assume root access, process managers
or binaries that have not been confirmed.

## Target

- Hosting type: PaaS — **Vercel** for the app, **Supabase Cloud** for Postgres,
  auth, storage and realtime.
- Web server: Vercel edge/CDN plus serverless functions. No nginx, Apache or IIS.
- Document root: not applicable; there is no document root to configure.
- Deploy method: git push to the connected repository. Every branch gets a preview
  deployment; `main` promotes to production.

## Build

- Where assets are built: on Vercel, Node 24 build image.
- What is uploaded: nothing manually. Static output goes to the CDN, server
  functions are deployed by the platform.
- What is never uploaded: `.env` files, service-role keys, database dumps.
- Env file location: Vercel project environment variables per environment
  (production, preview, development). Local development uses `.env.local`, which is
  git-ignored.

## Migrations

- Run by: a human or CI using the Supabase CLI, against a disposable preview
  database first, then production. **Never** applied by hand in the dashboard.
- Backup taken before: yes — a dated pre-migration backup is required and its
  restore must have been tested at least once.
- Rollback behaviour: migrations are **expand-first** (add column, backfill, then
  drop in a later release) so the previous app version keeps running if a deploy is
  reverted. Each migration ships with a written rollback.

## Scheduled tasks

| Task | Schedule | Purpose |
|---|---|---|
| Session auto-close | every 15 min | close idle table sessions (FR-019) |
| Reserve release | daily | release reserves older than 7 days (FR-034) |
| Payout batch | daily **(paid plan only)** | automatic payout for eligible businesses (FR-036) |
| Webhook reconciliation | hourly | recover payments whose webhook was missed |
| Wallet reconciliation | nightly | assert ledger sum equals stored balance |
| Backup verification | weekly | confirm the latest database backup restores |

On the Vercel Hobby tier the payout batch is replaced by a super-admin-triggered
action. Record which tier is in use before the payout milestone.

## Smoke tests after deploy

- [ ] Platform landing page returns 200
- [ ] A tenant subdomain returns 200 and shows the correct brand
- [ ] Owner can sign in and reach the dashboard
- [ ] A guest can place a sandbox order on an active service point
- [ ] Paystack webhook endpoint is reachable and verifies a sandbox signature
- [ ] The "Powered by Village Headmaster" badge is present in the served HTML
- [ ] `/api/health` reports the expected runtime and database connectivity

## Rollback

1. Revert the deployment in Vercel to the previous build.
2. Do **not** reverse migrations immediately — expand-first means the old build
   still works against the current schema.
3. If data is damaged, restore the dated pre-migration backup into the disposable
   project first, verify it, then decide.
4. Record what happened in `.aidev/retrospective.md`.

- [ ] Admin route denies a customer
- [ ] Logs show no new errors

## Rollback

- **Code:** how to revert to the previous release
- **Database:** what a code rollback does **not** undo
- **Files:** how uploads are preserved

## Maintenance

- Dependency update cadence:
- Backup schedule + where restores are tested:
- Who is responsible:
