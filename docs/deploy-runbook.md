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
| A **CNAME** target (e.g. `e69b0dd0b30b5e11.vercel-dns-017.com`) | External DNS: Cloudflare keeps the zone, Vercel just receives traffic for this hostname | ✅ **Yes — always** |
| **Nameservers** (`ns1/ns2.vercel-dns.com`) | Vercel DNS: Vercel hosts the **whole `vhm.ng` zone** | ❌ **Never, for this project** |

**Why nameservers are wrong here.** `vhm.ng` already serves two live products on
Cloudflare-managed DNS: the company landing page at the apex, and the property
platform at `community.vhm.ng`. Changing nameservers moves the **entire zone** to
Vercel. Unless every record is recreated there first, the moment the change
propagates, **both of those live products stop resolving.** That is an outage of
two working sites to deploy a third.

If Vercel shows the nameserver message on the `*.order.vhm.ng` row, look for
**"Use a different DNS method"** or an expandable **CNAME** option on that row.
Wildcard domains are supported over external DNS.

### The records to add

Use the **exact target Vercel shows in your own project**. Vercel now issues a
per-project CNAME target of the form `<hash>.vercel-dns-0NN.com`; the older generic
`cname.vercel-dns.com` also works but is less specific. Take the value from your
dashboard, not from this document.

| Type | Name | Content | Proxy |
|---|---|---|---|
| `CNAME` | `order` | the target Vercel shows (e.g. `e69b0dd0b30b5e11.vercel-dns-017.com`) | **DNS only (grey)** |
| `CNAME` | `*` | the **same** target | **DNS only (grey)** |

**Two records, and neither touches an existing one.**

- `order` → the platform's landing page. A specific record, so it always wins over
  the wildcard.
- `*` → the catch-all for tenants (`zema.order.vhm.ng`).

### Why DNS-only (grey cloud) for these two

A **wildcard** certificate is issued through a DNS-01 challenge, which Cloudflare's
proxy intercepts. With the orange cloud on `*`, Vercel will remain at **Invalid
Configuration** indefinitely, and tenant sites will fail their TLS handshake.

Your existing records are proxied and working, and they should stay that way —
proxy works fine for single hostnames whose certificates already exist. It is
specifically the *new wildcard* that cannot be validated through the proxy.

Once Vercel shows **Valid Configuration** on both domains and the certificates are
issued, you may switch proxy on for these two records if you want Cloudflare
caching. Test `https://zema.order.vhm.ng` immediately after any such change.

**Leave every existing record exactly as it is** — the apex `vhm.ng`, `www`,
`community`, and anything else already there. A wildcard is matched *last*:
Cloudflare resolves the most specific record first, so `community.vhm.ng` keeps
going to the property platform.

> **Why `*` alone is not enough.** A wildcard does not match a second-level name
> unless a specific record exists. That is why `order` needs its own record rather
> than relying on `*`.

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
