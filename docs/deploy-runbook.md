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

### Why the wildcard shows no CNAME option

This is a documented Vercel limitation, not a mistake in this runbook. From Vercel's
domain docs:

> *"Vercel needs access to DNS challenges to issue and renew wildcard certificates.
> Use the nameservers method, or delegate certificate validation if you can't change
> your domain's nameservers."*

A wildcard certificate requires a **DNS-01 challenge**: Vercel must write a
`_acme-challenge` TXT record. Cloudflare owns the zone, so Vercel cannot write it.
A plain CNAME would route traffic but the certificate could never be issued — which
is why Vercel does not offer it.

**The supported path that keeps Cloudflare** is *delegating certificate validation*:
give Vercel control of one small subdomain and nothing else.

### Step 4a — enable Vercel DNS management (in Vercel, not Cloudflare)

1. Vercel team **Domains** page → select `vhm.ng` → **DNS Records** tab →
   **Set up Vercel DNS**.
2. **Keep your nameservers at Cloudflare.** This step only lets Vercel manage the
   delegated challenge zone; it does not move the domain.

### Step 4b — the records to add in Cloudflare

> **Names are relative to the `vhm.ng` zone.** The wildcard is `*.order.vhm.ng`, so
> the challenge is delegated one level deeper than Vercel's own example (which
> assumes `*.acme.com` at the apex).

| Type | Name | Value | Proxy |
|---|---|---|---|
| `NS` | `_acme-challenge.order` | `ns1.vercel-dns.com.` | n/a (NS is never proxied) |
| `NS` | `_acme-challenge.order` | `ns2.vercel-dns.com.` | n/a |
| `CNAME` | `*` | `e69b0dd0b30b5e11.vercel-dns-017.com` | **DNS only (grey)** |

If Cloudflare rejects the short name, use the full name
`_acme-challenge.order.vhm.ng`. Keep the trailing dots on the NS values.

**Use your own project's CNAME target**, not the string above — it is the value
already proven working for `order.vhm.ng` in your dashboard.

**What these do:**

- The two `NS` records delegate **certificate validation only**. They do not route
  tenant traffic.
- The `*` **CNAME** routes all tenant traffic to Vercel.
- `order.vhm.ng` keeps its own existing CNAME, which always wins over the wildcard.

### Why DNS-only (grey cloud) on the `*` record

The wildcard certificate is validated through the delegated `_acme-challenge` zone.
Cloudflare's proxy sits in front of the `*` record and can interfere with validation
and with Vercel's TLS termination. Grey cloud removes that interference.

Your existing records stay proxied — proxy is fine for single hostnames with
already-issued certificates. It is specifically the new wildcard that must be grey
until its certificate exists. Once Vercel reports **Valid Configuration** and
`https://test.order.vhm.ng` serves over HTTPS, you may re-enable proxy and retest
immediately.

### ⚠️ Maintenance note — do not delete these records later

While `_acme-challenge.order.vhm.ng` is delegated to Vercel, no other provider can
issue a wildcard certificate for that name. That is acceptable here because only
this project serves `*.order.vhm.ng`.

The real risk is future tidying: if someone removes those NS records believing they
are stray, certificates stop renewing silently and tenant sites break **at expiry**,
weeks later, with no obvious cause. Vercel's docs warn about exactly this. If you
ever need to move off this method, migrate to full subdomain delegation
(`NS order → ns1/ns2.vercel-dns.com`) rather than simply deleting the records.

**Leave every existing record exactly as it is** — the apex `vhm.ng`, `www`,
`community`, and anything else already there. A wildcard is matched *last*:
Cloudflare resolves the most specific record first, so `community.vhm.ng` keeps
going to the property platform.

> **Why `*` alone is not enough for the landing page.** A wildcard does not match a
> second-level name unless a specific record exists. That is why `order` needs its
> own record rather than relying on `*`.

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

# Wildcard: proves tenant resolution AND that the certificate covers the wildcard
curl.exe -sI https://test.order.vhm.ng

# These must all be 404
curl.exe -sI https://evilorder.vhm.ng
curl.exe -sI https://www.order.vhm.ng
curl.exe -sI https://community.order.vhm.ng
```

Expected: first four **200**, last three **404**. If a reserved host returns 200,
tenant isolation is broken and the deploy must be rolled back.

**Certificate check** — the wildcard cert must cover the tenant host:

```powershell
# Should report the certificate subject/SAN covering *.order.vhm.ng, not an error
curl.exe -svI https://test.order.vhm.ng 2>&1 | Select-String "subject|issuer|SSL"
```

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
