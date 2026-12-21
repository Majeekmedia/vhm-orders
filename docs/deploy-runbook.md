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

### Web Push (M6, optional — FR-039 / FR-064)

Push is best-effort: with these unset the board polls and the status page is the
source of truth, and no notification is sent. To enable notifications:

| Name | Value | Notes |
|---|---|---|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | from `npx web-push generate-vapid-keys` | safe in browser |
| `VAPID_PRIVATE_KEY` | from the same command | **server only** |
| `VAPID_SUBJECT` | e.g. `mailto:orders@vhm.ng` or `https://order.vhm.ng` | optional; defaults to the platform domain |

**iOS:** Safari only delivers Web Push to a site that has been **added to the home
screen** (Share -> Add to Home Screen) and opened from that icon. On a plain Safari
tab the status page says notifications are not available and remains the live status.
Android Chrome delivers push without installing.

> **Rotate first.** The `service_role` key and database password were shared in
> chat. Rotate them in Supabase before you paste the new values here, and use the
> **new** ones in Vercel.

## 3. Add the domain (you)

Vercel → **orders project** → **Settings → Domains**:

| Domain to add | Purpose |
|---|---|
| `order.vhm.ng` | This platform's own landing page |

**At launch, add only `order.vhm.ng`.** Tenant subdomains (`zema.order.vhm.ng`) are
added individually as each business is provisioned — it is a single CNAME and a single
Vercel domain entry per tenant. See step 4 for why the wildcard is deferred.

Do **not** add `vhm.ng` or `www.vhm.ng` here.

### Which host serves what — the whole picture

| Host | Served by | Purpose |
|---|---|---|
| `vhm.ng`, `www.vhm.ng` | **existing Vercel project — leave alone** | Company landing page promoting Village Headmaster as a whole |
| `community.vhm.ng` | **existing Vercel project — leave alone** | Property management platform |
| `order.vhm.ng` | orders project | This platform's landing page |
| `admin.order.vhm.ng` | orders project | Super admin console |
| `<slug>.order.vhm.ng` | orders project | Tenant sites — one domain entry each |

The orders platform owns **only its own namespace**. `vhm.ng` is the company's
front door and already serves a marketing site; claiming it here would silently
replace that page with an ordering-platform shell. The middleware enforces the same
rule — `vhm.ng` resolves to `unknown` in this app and is never a tenant.

Vercel will show the DNS record it wants. Add it in Cloudflare as described in step 4.

## 4. Cloudflare DNS (you) — add AFTER step 3

Cloudflare → `vhm.ng` → **DNS → Records → Add record**.

### ⚠️ Vercel offers TWO different methods. Read this before choosing.

When you add a domain, Vercel may show **either** a CNAME target **or** a
"update your nameservers to `ns1.vercel-dns.com` / `ns2.vercel-dns.com`" message.
They are not alternatives for the same thing — they are two different DNS
architectures:

| Vercel is asking for | What it means | Use it? |
|---|---|---|
| A **CNAME** target (e.g. `e69b0dd0b30b5e11.vercel-dns-017.com`) | External DNS: Cloudflare keeps the zone, Vercel just receives traffic for this hostname | ✅ **Yes, for `order`** |
| **Nameservers** (`ns1/ns2.vercel-dns.com`) | Vercel DNS: Vercel hosts the **whole `vhm.ng` zone** | ❌ **Never, for this project** |

**Why full nameservers are wrong here.** `vhm.ng` already serves two live products
on Cloudflare-managed DNS: the company landing page at the apex, and the property
platform at `community.vhm.ng`. Changing nameservers moves the **entire zone** to
Vercel. Unless every record is recreated there first, the moment the change
propagates, **both of those live products stop resolving.** That is an outage of
two working sites to deploy a third.

### Why the wildcard is deferred — and what to do instead at launch

**Do not add `*.order.vhm.ng` for launch.** Ship with per-tenant subdomains instead.

A wildcard certificate needs a **DNS-01 challenge** that Vercel must write. Cloudflare
owns the zone, so Vercel cannot write it, and therefore offers no CNAME option — only
a full nameserver migration (which would move the entire `vhm.ng` zone and take the
company landing page and `community.vhm.ng` down).

Vercel's documented workaround is delegating `_acme-challenge.order.vhm.ng` to Vercel's
nameservers. It works, but it introduces a record set that silently breaks certificate
renewal if anyone ever tidies it away — and renewal failures surface weeks later as
expired-certificate errors on live tenant sites.

**The wildcard is a scale optimisation, not a launch requirement.** With one client and
a handful of venues, adding each tenant hostname individually is simpler, uses the
pattern already proven on this domain, and has nothing to break later.

#### What to do instead — one CNAME per tenant

For each business, add its hostname in Cloudflare:

| Type | Name | Value | Proxy |
|---|---|---|---|
| `CNAME` | `zema.order` | `e69b0dd0b30b5e11.vercel-dns-017.com` | Orange or grey |
| `CNAME` | `grand-hotel.order` | `e69b0dd0b30b5e11.vercel-dns-017.com` | Orange or grey |

Then add the same hostname in Vercel → **Settings → Domains** as a normal subdomain.

**Why this works:** it is exactly how `community.vhm.ng` already runs on this domain —
a single subdomain CNAME to Vercel, certificate issued normally, Cloudflare proxy
enabled, in production. Nothing new is being invented.

**Scale limit:** 50 custom domains per project on the Hobby plan. That is 50 tenants
before the wildcard becomes necessary.

**When to revisit:** once you have enough tenants that adding a record each time is
genuinely painful (roughly 20+), switch to the wildcard with `_acme-challenge`
delegation. Documented below for that day, not for now.

#### Wildcard method (phase 2 — read only when you need it)

> **Cloudflare stays authoritative. Do not migrate nameservers.**

1. Vercel team **Domains** → `vhm.ng` → **DNS Records** tab → **Set up Vercel DNS**.
   **Keep nameservers at Cloudflare.** If Vercel shows a *"Prepare records — copy any
   existing DNS records to Vercel"* screen, that is the **full migration wizard** and is
   **not** the step you want; back out of it. It prepares the zone for a nameserver move.
2. Add in **Cloudflare only** (never in Vercel's DNS editor — those records are inert
   while Cloudflare is authoritative):

   | Type | Name | Value | Proxy |
   |---|---|---|---|
   | `NS` | `_acme-challenge.order` | `ns1.vercel-dns.com.` | n/a |
   | `NS` | `_acme-challenge.order` | `ns2.vercel-dns.com.` | n/a |
   | `CNAME` | `*` | `<project>.vercel-dns-017.com` | **DNS only (grey)** |

3. Never delete the two `NS` records. They validate certs only and do not route
   traffic, but removing them stops renewals silently.

**Leave every existing record exactly as it is** — the apex `vhm.ng`, `www`,
`community`, and anything else already there. A wildcard is matched *last*:
Cloudflare resolves the most specific record first, so `community.vhm.ng` keeps
going to the property platform.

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

Run these and record the actual output.

> **Note on `test.order.vhm.ng`.** No tenant exists yet, so this host proves the
> **wildcard resolves and has a working certificate**. The page itself renders a
> tenant shell for the slug `test`, which is expected until M2 provisioning exists.
> What matters here is that TLS succeeds and the app responds.

```powershell
# The health endpoint must report Node 24 and Supabase configured
curl.exe -s https://<project>.vercel.app/api/health

# Landing page and console
curl.exe -sI https://order.vhm.ng
curl.exe -sI https://admin.order.vhm.ng

# These must all be 404 — the app refuses hosts it does not own
curl.exe -sI https://evilorder.vhm.ng
curl.exe -sI https://www.order.vhm.ng
curl.exe -sI https://community.order.vhm.ng
```

Expected: first three **200**, last three **404**. If a reserved host returns 200,
tenant isolation is broken and the deploy must be rolled back.

**Certificate check** — `order.vhm.ng` must serve valid TLS:

```powershell
curl.exe -svI https://order.vhm.ng 2>&1 | Select-String "subject|issuer|SSL"
```

**When you add the first tenant**, verify its hostname the same way before sharing
the QR code:

```powershell
curl.exe -sI https://zema.order.vhm.ng
curl.exe -svI https://zema.order.vhm.ng 2>&1 | Select-String "subject|issuer"
```

Both must return 200 with a valid certificate. Do not print QR codes until this
passes — a QR code pointing at a broken site is a printed apology.

## 7. Confirm nothing else was disturbed

```powershell
# Company landing page — must still be the property-management marketing site
curl.exe -sI https://vhm.ng

# Property platform — must still return 200
curl.exe -sI https://community.vhm.ng

# Nameservers must STILL be Cloudflare. If these changed to vercel-dns.com,
# revert the nameserver change in your registrar immediately.
Resolve-DnsName -Name vhm.ng -Type NS | Select-Object -ExpandProperty NameHost
```

Both URLs must still return 200 **and still serve their original content**. The
nameservers must still read `*.ns.cloudflare.com`.

If either site fails, or the nameservers changed, a domain was claimed by the wrong
project or the zone was moved. Remove the domain from the orders project, restore
the record, and revert the nameserver change at the registrar before doing anything
else. Do not continue to step 8 until both live sites are healthy again.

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
