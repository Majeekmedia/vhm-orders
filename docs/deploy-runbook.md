# Deploy runbook — Vercel + `order.vhm.ng`

Step-by-step, in the order that works. Do not skip ahead: the order exists because
each step depends on the previous one.

**Steps 1–3 need you** (dashboard access I do not have). Steps 4–7 I can do, or you
can follow them. Step 8 is verification.

---

## 1. Create the Vercel project (you)

1. Go to [vercel.com/new](https://vercel.com/new)
2. **Import Git Repository** → choose `Majeekmedia/vhm-orders`
3. Framework Preset: **Next.js** (auto-detected)
4. **Do not change Build Command.** `vercel.json` sets it to
   `npm run build`, which runs `next build` and then the client-secret guard.
5. Leave Root Directory empty (the repo root *is* the app)
6. Click **Deploy**.

> **What actually happens on that first deploy.** The build will very likely
> **succeed**, because `lib/env.ts` treats the Supabase variables as optional until
> M2 — the app is designed to boot without them. The site will come up, `/` will
> 404 every host until `PLATFORM_BASE_DOMAIN` is set, and `/api/health` will report
> `configuration: ok` but every `configured` flag `false`. That is a working deploy
> with no data connection, not a failure. Add the variables in step 2 and redeploy.

> ⚠️ **This must be a NEW project.** Do not add these domains to the existing
> `community.vhm.ng` project. That would send tenant traffic to the property
> platform.

## 2. Add environment variables (you)

Vercel → your new project → **Settings → Environment Variables**.
Add each one for **Production, Preview and Development** unless stated.

| Name | Value | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://jiqkdceqjpqbgiknlqgk.supabase.co` | safe in browser |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | your anon key | safe in browser |
| `SUPABASE_SERVICE_ROLE_KEY` | your service_role key | **server only** |
| `PLATFORM_BASE_DOMAIN` | `order.vhm.ng` | drives tenant resolution |

Not yet needed (M8): `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`,
`NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY`, `CRON_SECRET`.

> **Rotate first.** The `service_role` key and database password were shared in
> chat. Rotate them in Supabase before you paste the new values here, and use the
> **new** ones in Vercel.

## 3. Add the domains (you)

Vercel → **orders project** → **Settings → Domains**:

| Domain to add | Purpose |
|---|---|
| `order.vhm.ng` | This platform's own landing page |
| `*.order.vhm.ng` | Every tenant site (`zema.order.vhm.ng`) |

**Add only these two.** Do **not** add `vhm.ng` or `www.vhm.ng` here.

### Which host serves what — the whole picture

| Host | Served by | Purpose |
|---|---|---|
| `vhm.ng`, `www.vhm.ng` | **existing Vercel project — leave alone** | Company landing page promoting Village Headmaster as a whole |
| `community.vhm.ng` | **existing Vercel project — leave alone** | Property management platform |
| `order.vhm.ng` | orders project | This platform's landing page |
| `admin.order.vhm.ng` | orders project | Super admin console |
| `*.order.vhm.ng` | orders project | Tenant ordering sites |

The orders platform owns **only its own namespace**. `vhm.ng` is the company's
front door and already serves a marketing site; claiming it here would silently
replace that page with an ordering-platform shell. The middleware enforces the same
rule — `vhm.ng` resolves to `unknown` in this app and is never a tenant.

Vercel will show the DNS records it wants. **Do not add them in Cloudflare yet** —
step 4 covers that, and adding them out of order leaves every subdomain pointing at
nothing.

## 4. Cloudflare DNS (you) — add AFTER step 3

Cloudflare → `vhm.ng` → **DNS → Records → Add record**.

| Type | Name | Content | Proxy |
|---|---|---|---|
| `CNAME` | `order` | `cname.vercel-dns.com` | see note |
| `CNAME` | `*` | `cname.vercel-dns.com` | see note |

**Two records, and neither touches an existing one.**

- `order` → the platform's landing page. A specific record, so it always wins over
  the wildcard.
- `*` → the catch-all for tenants (`zema.order.vhm.ng`).

**Leave every existing record exactly as it is** — the apex `vhm.ng`, `www`,
`community`, and anything else already there. A wildcard is matched *last*:
Cloudflare resolves the most specific record first, so `community.vhm.ng` keeps
going to the property platform.

> **Why `*` alone is not enough.** A wildcard does not match the bare apex or a
> second-level name unless a record exists. That is why `order` needs its own
> record rather than relying on `*`.

**Note on the proxy (orange cloud):** your existing records are proxied and working,
so proxy is proven for this setup. But a proxied **wildcard** is a different case —
Cloudflare's proxy can interfere with Vercel's per-hostname certificate issuance. Do
this:

1. Add both records with proxy **ON** (orange), matching your existing setup.
2. Wait for Vercel to show **Valid Configuration** on both domains.
3. If a certificate fails or it stays invalid, switch **that one record** to
   **DNS only** (grey) and re-check.

**Do not touch the existing `community` record.** It must keep resolving to the
property platform.

## 5. Deploy (you or me)

**Option A — dashboard:** Vercel → Deployments → **Redeploy** on the latest commit.

**Option B — CLI:**
```powershell
npm i -g vercel
vercel login
cd C:\Users\HP\Desktop\Dev_workspace\projects\vhm-orders
vercel --prod
```

## 6. Verify (evidence goes in `.aidev/evidence/deploy-verification.md`)

Run these and record the actual output:

```powershell
# The health endpoint must report Node 24 and Supabase configured
curl.exe -s https://<project>.vercel.app/api/health

# Tenant resolution on the real domain
curl.exe -sI https://zema.order.vhm.ng
curl.exe -sI https://admin.order.vhm.ng
curl.exe -sI https://order.vhm.ng

# These must all be 404
curl.exe -sI https://evilorder.vhm.ng
curl.exe -sI https://www.order.vhm.ng
curl.exe -sI https://community.order.vhm.ng
```

Expected: first three **200**, last three **404**. If a reserved host returns 200,
tenant isolation is broken and the deploy must be rolled back.

## 7. Confirm nothing else was disturbed

```powershell
# Company landing page — must still be the property-management marketing site
curl.exe -sI https://vhm.ng

# Property platform — must still return 200
curl.exe -sI https://community.vhm.ng
```

Both must still return 200 **and still serve their original content**. If either
changed, a domain was claimed by the wrong project — remove it from the orders
project immediately and restore the record before doing anything else.

## 8. Rollback

Vercel → Deployments → previous deployment → **Promote to Production**.
No migration is involved in this deploy, so rollback is a single action. If a
future deploy includes a migration, read `steering/deployment.md` first —
migrations are expand-first and are **not** reversed by a Vercel rollback.

---

## Known gaps at this point

- No authentication yet, so every page is public. This is M2–M4 work, not a deploy bug.
- `admin.order.vhm.ng` renders the console shell but has no access control. **Do not
  provision real businesses until auth lands (M4).**
- Paystack is not wired (M8).
