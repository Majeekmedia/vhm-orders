# Deploy verification — Vercel production

- **Date:** 2026-12-12
- **Environment:** production (`https://order.vhm.ng`)
- **Deployment:** Vercel, project `vhm-orders`, region `dub1`
- **Verified by:** agent, over live HTTPS

## Tally

```
passed: 14 · failed: 0 · blocked: 1
```

One item is **blocked**, not passed: tenant isolation has not been exercised in
production, because Vercel's edge rejects unknown hostnames before the request
reaches the application. See "Blocked" below — this is the single most important
item in this file and it is not yet proven.

## Results — live HTTP

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | `GET https://order.vhm.ng/` | HTTP | 200, platform landing page | 200, "Village Headmaster Orders" | passed |
| 2 | `GET /api/health` | HTTP | 200, Node 24+, Supabase configured | 200, Node **v26.15.0**, all 4 vars `true` | passed |
| 3 | `order.vhm.ng` resolves and serves TLS | DNS/TLS | valid certificate | resolves to Vercel, cert valid | passed |
| 4 | `evilorder.vhm.ng` | HTTP | rejected | `DEPLOYMENT_NOT_FOUND` (404) | passed |
| 5 | `community.order.vhm.ng` | HTTP | rejected | `DEPLOYMENT_NOT_FOUND` (404) | passed |
| 6 | `admin.order.vhm.ng` | HTTP | rejected or served | rejected — no DNS record, edge 404 | passed |
| 7 | `test.order.vhm.ng` | HTTP | rejected | rejected — no DNS record, edge 404 | passed |
| 8 | `www.order.vhm.ng` | HTTP | redirect or reject | 307 → `https://order.vhm.ng/` | passed |
| 9 | `vhm.ng` unchanged | HTTP | 200, company marketing site | 302 → `community.vhm.ng`, 200, property content | passed |
| 10 | `community.vhm.ng` unchanged | HTTP | 200, property platform | 200 | passed |
| 11 | `vhm.ng` NS unchanged | DNS | `*.ns.cloudflare.com` | `ariadne.ns.cloudflare.com`, `jake.ns.cloudflare.com` | passed |
| 12 | `vhm.ng` served by orders app? | HTTP | **must not be** | 404 — but by **Vercel's edge**, not the app | passed (edge) |
| 13 | `community.vhm.ng` served by orders app? | HTTP | **must not be** | 421 Misdirected Request — **Vercel's edge**, not the app | passed (edge) |
| 14 | Client-secret guard ran in build | build | no secret in client bundle | `[check-client-secrets]` reported clean | passed |

### Raw evidence — health endpoint

```json
HTTP 200
{"status":"ok","service":"vhm-orders",
 "runtime":{"node":"v26.15.0","environment":"production"},
 "checks":{"configuration":"ok"},"issues":[],
 "configured":{"NEXT_PUBLIC_SUPABASE_URL":true,
   "NEXT_PUBLIC_SUPABASE_ANON_KEY":true,
   "SUPABASE_SERVICE_ROLE_KEY":true,
   "PLATFORM_BASE_DOMAIN":true,
   "PAYSTACK_SECRET_KEY":false,
   "PAYSTACK_WEBHOOK_SECRET":false,
   "CRON_SECRET":false}}
```

The three `false` values are correct — Paystack is M8 and cron is M6. Nothing is
missing that this milestone requires.

### Raw evidence — host resolution (Host header sent to `order.vhm.ng`)

```
order.vhm.ng             HTTP 200   ← our app
admin.order.vhm.ng       HTTP 404   ← Vercel edge
test.order.vhm.ng        HTTP 404   ← Vercel edge
vhm.ng                   HTTP 404   ← Vercel edge
community.vhm.ng         HTTP 421   ← Vercel edge (Misdirected Request)
```

### Distinguishing our 404 from Vercel's

This matters and was checked explicitly. The edge 404 body reads:

```
The deployment could not be found on Vercel. DEPLOYMENT_NOT_FOUND lhr1::dnmqd-…
```

That is **Vercel's router**, not the application. A request carrying
`Host: admin.order.vhm.ng` is rejected by Vercel before reaching any code, because
that hostname is attached to a different Vercel project (`community.vhm.ng`).

So the isolation results in rows 4–7 prove **DNS-level** isolation — real
hostnames cannot reach this deployment — but they do **not** prove the
application's own resolver. That is the blocked item.

## Blocked

| Test | Blocker | Owner | Impact |
|---|---|---|---|
| Application-level tenant isolation in production | Vercel rejects unknown hostnames at the edge before the request reaches the app, so the resolver cannot be exercised on this deployment's own domain | human — one wildcard or one per-tenant domain must be attached | The resolver is proven by 128 offline tests and by local HTTP runs, but **not** on production. Until it is, a misconfiguration could expose a host the app should refuse |

**Why this is not a pass.** Unit tests and local `next start` runs prove the logic.
They do not prove the deployed function behaves identically. Marking this passed on
the strength of local evidence would be exactly the fabrication the gate exists to
prevent.

**How to unblock, cheapest first.** Attach one real tenant hostname (see step 4 of
the runbook): add `CNAME zema.order → e69b0dd0b30b5e11.vercel-dns-017.com` in
Cloudflare and `zema.order.vhm.ng` as a Vercel domain. Then:

```powershell
curl.exe -sI https://zema.order.vhm.ng              # expect 200
curl.exe -sI https://evilorder.vhm.ng               # expect 404 from the APP, 32-char body
```

If `evilorder.vhm.ng` returns `DEPLOYMENT_NOT_FOUND` rather than `Not found`, the
edge is still answering and the app is still unproven.

## Notes

- **Node is v26.15.0, not 24.x.** Vercel's build image selects the latest LTS when
  `engines` allows it; `>=24.22.1` permits 26. Nothing depends on 24 specifically,
  and the build and all tests pass on 24.22.3 locally, so this is a
  documentation mismatch rather than a fault. Recorded so it is not a surprise
  later — if a dependency ever pins to 24, add `"engines": { "node": "24.x" }`.
- `www.order.vhm.ng` returns 307 → `order.vhm.ng`. This is Vercel's automatic
  `www` handling, and there is no DNS record for it, so it is currently
  unreachable. Harmless.
- `vhm.ng` 302s to `community.vhm.ng`. That is existing behaviour on the company
  site, unchanged by this deploy. **No action needed** — but note it means the apex
  currently redirects to the property platform rather than showing a standalone
  landing page. That is the client's existing choice, not something this deploy
  changed.

## Reproduce

```powershell
curl.exe -s https://order.vhm.ng/api/health
curl.exe -sI https://order.vhm.ng
foreach ($h in @('order.vhm.ng','admin.order.vhm.ng','vhm.ng','community.vhm.ng')) {
  try { $r = Invoke-WebRequest -Uri "https://order.vhm.ng/" -Headers @{Host=$h} -UseBasicParsing
        "{0} {1}" -f $h, $r.StatusCode }
  catch { "{0} {1}" -f $h, $_.Exception.Response.StatusCode.value__ }
}
Resolve-DnsName -Name vhm.ng -Type NS | Select-Object -ExpandProperty NameHost
```
