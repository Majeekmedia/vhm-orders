---
project: VHM Orders
profile: nextjs-ts
checked_at: 2026-12-11
---

# Hosting capability sheet — VHM Orders

> Fill this **before** the agent proposes architecture, dependencies or build
> steps. The deployment environment is a real engineering constraint.
> **Local development capability is not production hosting capability.**

Decided 2026-12-11 with the client: **Vercel (PaaS) + Supabase (managed
Postgres) + Paystack.** This is a managed platform, not shared cPanel, so the
usual PHP/cPanel constraints do not apply. The constraints that *do* apply are
listed below.

## Required capability

- **Runtime:** Node.js 24.x LTS. Build image must provide it; local machine is on
  22.14.0 and must be upgraded before the first install.
- **Framework:** Next.js 15+ (App Router) on React 19, TypeScript strict mode.
- **Database:** PostgreSQL 15+ managed by Supabase, accessed over TLS via the
  connection pooler. No local Postgres required for development.
- **Web server:** Vercel edge/CDN for static and serverless functions. No Apache,
  nginx or IIS is configured or required. No PHP.
- **Hosting type:** PaaS (Vercel) with managed database (Supabase Cloud).
- **Shell access:** No terminal on the production host. Deployment is git-push
  driven; migrations run through CI or the Supabase CLI from a workstation, never
  by hand-editing production data.
- **Background jobs:** No long-running worker process. Vercel Cron for scheduled
  work (payout batch, session auto-close, reserve release). Realtime updates use
  Supabase Realtime subscriptions, not a self-hosted socket server.
- **Frontend build:** Built on Vercel (Node 24 in the build image). No manual
  asset upload. Preview deployments per branch.
- **Storage:** Supabase Storage for menu and logo images. Vercel's filesystem is
  read-only and ephemeral, so nothing is written to disk at runtime.
- **Email:** Transactional provider required (candidate: Resend) with SPF and DKIM
  configured on the platform sending domain. Provider to be confirmed before the
  invite/notification milestone.

## What the host provides

Record the actual answers, with how you verified them.

| Capability | Actual | Verified by |
|---|---|---|
| Runtime | Node 24.x in the Vercel build image; serverless function runtime | Vercel documented default; confirm on first deploy |
| Database version | PostgreSQL 15+ on Supabase Cloud | Supabase project settings (not yet created) |
| PHP extensions / native modules | Not applicable — no PHP. Native modules avoided; pure-JS dependencies only | Architecture decision |
| Cron | Vercel Cron, minimum 1-minute granularity on paid plans; daily on Hobby | Vercel plan limits — **blocks automatic daily payout on Hobby** |
| Symlinks | Not applicable — no shared-hosting filesystem | — |
| Outbound HTTP | Allowed (Paystack API, email provider) | Vercel documented |
| Inbound webhooks | Public HTTPS endpoint reachable; raw body access available for signature verification | Requires route handler reading the raw request body |
| SSL | Automatic per-deployment and wildcard certificate for the platform domain | Vercel domain settings |

## Compatibility verdict

- **Every dependency has a reason:** yes — no dependency is added without a
  requirement id behind it.
- **Anything the host cannot do:**

- **No persistent process.** Anything assumed to "keep running" (a queue worker,
  a socket server, a scheduler loop) is unavailable. Realtime is delegated to
  Supabase Realtime; scheduled work to Vercel Cron.
- **Cron is plan-dependent.** Automatic daily payout needs a paid Vercel plan.
  On Hobby, daily cron is not available — payout must be triggered by super admin
  or by an external scheduler. This is a cost decision, not a technical one.
- **No filesystem persistence.** Receipts, exports and generated PDFs must be
  streamed in the response or written to Supabase Storage.
- **Serverless execution timeout.** Long-running exports must be chunked or
  moved to a job table processed in batches.
- **Wildcard subdomains** for `*.order.vhm.ng`: the domain is live and already
  serves `community.vhm.ng` in production, so DNS is under VHM control. Tenants live
  under the `order.` namespace so they cannot collide with the property platform or
  any future VHM product.

## Build and deploy location

- **Frontend assets built:** on Vercel, from the connected git repository.
- **Migrations run:** from a workstation or CI using the Supabase CLI against a
  disposable preview database first, then production, with a recorded rollback.
- **Secrets stored:** Vercel environment variables and Supabase project secrets.
  Never in the repository; `.env.example` lists names only, never values.

## Incompatibilities and alternatives

| Requirement | Host reality | Alternative |
|---|---|---|
| Automatic daily payout | Hobby cron is daily-limited and imprecise | Paid Vercel plan, or super-admin-triggered batch payout in v1 |
| Instant payout on request | Paystack settles T+1; no instant funds | Payout only from settled balance, with 5% reserve held 7 days |
| Custom domains per business | Wildcard cert covers subdomains only | Phase 2: Vercel domain API per tenant |
| Kitchen printer integration | Serverless cannot hold a socket to a LAN printer | Out of v1 — web boards and push only |
| Full offline POS | No local database on host; PWA cache only | Cache reads + queue writes, as specified in FR-065 |

> Compatibility is part of the definition of done. A project is not ready if it
> builds locally but depends on a runtime the production host cannot provide.

## Not yet verified — must be confirmed before the relevant milestone

| Item | Why it matters | Blocks |
|---|---|---|
| Vercel plan tier (Hobby vs Pro) | Automatic daily payout availability | Payout milestone |
| Email provider choice and domain verification | Invites and receipts | Auth milestone |
| Wildcard DNS record for `*.order.vhm.ng` | No subdomains means no per-business customer site | Customer site milestone |
| Written Paystack confirmation of the funds-holding arrangement | Compliance file, not the build — the model is already live on `community.vhm.ng` | Go-live |

