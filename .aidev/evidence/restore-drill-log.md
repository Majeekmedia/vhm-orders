# Restore drill log

A backup that has not been restored is an assumption. Each entry below records a
full drill against the live dataset: fresh dump, restore to a scratch database,
fingerprint comparison by count and content hash, then cleanup.

## 2026-12-12T10:12:38.818Z — drill PASSED

- Dump: `vhm-orders_2026-12-12_10-11-08_restore-drill.dump`
- Live database fingerprinted read-only; nothing was written to it.
- Scratch database `restore_test_mxk99a7u` created, restored into, compared, then dropped.
- Result: every table matched by count **and** content hash.

| Table | Live rows | Restored rows | Match |
|---|---|---|---|
| businesses | 1 | 1 | yes |
| roles | 5 | 5 | yes |
| role_permissions | 60 | 60 | yes |
| business_members | 0 | 0 | yes |
| venues | 0 | 0 | yes |
| service_points | 0 | 0 | yes |
| short_links | 0 | 0 | yes |
| platform_admins | 1 | 1 | yes |
| signup_requests | 0 | 0 | yes |
| audit_log | 16 | 16 | yes |

## 2026-12-12T10:28:36.139Z — FULL drill PASSED

- Archives: `vhm-orders_2026-12-12_10-26-40_full-drill.dump` + `vhm-orders_2026-12-12_10-26-40_full-drill.auth.dump`
- Restored identity first, then application data, into a scratch database.
- Content hashes: every table matched.
- Orphaned members: 0. Users with usable credentials: 1/1.

| Table | Live | Restored | Match |
|---|---|---|---|
| public.businesses | 1 | 1 | yes |
| public.roles | 5 | 5 | yes |
| public.role_permissions | 60 | 60 | yes |
| public.business_members | 0 | 0 | yes |
| public.venues | 0 | 0 | yes |
| public.service_points | 0 | 0 | yes |
| public.short_links | 0 | 0 | yes |
| public.platform_admins | 1 | 1 | yes |
| public.signup_requests | 0 | 0 | yes |
| public.audit_log | 18 | 18 | yes |
| auth.users | 1 | 1 | yes |
| auth.identities | 1 | 1 | yes |

## 2026-12-12T10:30:42.740Z — FULL drill PASSED

- Archives: `vhm-orders_2026-12-12_10-28-47_full-drill.dump` + `vhm-orders_2026-12-12_10-28-47_full-drill.auth.dump`
- Restored identity first, then application data, into a scratch database.
- Content hashes: every table matched.
- Orphaned members: 0. Users with usable credentials: 1/1.

| Table | Live | Restored | Match |
|---|---|---|---|
| public.businesses | 1 | 1 | yes |
| public.roles | 5 | 5 | yes |
| public.role_permissions | 60 | 60 | yes |
| public.business_members | 0 | 0 | yes |
| public.venues | 0 | 0 | yes |
| public.service_points | 0 | 0 | yes |
| public.short_links | 0 | 0 | yes |
| public.platform_admins | 1 | 1 | yes |
| public.signup_requests | 0 | 0 | yes |
| public.audit_log | 18 | 18 | yes |
| auth.users | 1 | 1 | yes |
| auth.identities | 1 | 1 | yes |

## 2026-12-12T10:33:17.508Z — FULL drill PASSED

- Archives: `vhm-orders_2026-12-12_10-31-06_full-drill.dump` + `vhm-orders_2026-12-12_10-31-06_full-drill.auth.dump`
- Restored identity first, then application data, into a scratch database.
- Content hashes: every table matched.
- Orphaned members: 0. Users with usable credentials: 1/1.

| Table | Live | Restored | Match |
|---|---|---|---|
| public.businesses | 1 | 1 | yes |
| public.roles | 5 | 5 | yes |
| public.role_permissions | 60 | 60 | yes |
| public.business_members | 1 | 1 | yes |
| public.venues | 0 | 0 | yes |
| public.service_points | 0 | 0 | yes |
| public.short_links | 0 | 0 | yes |
| public.platform_admins | 1 | 1 | yes |
| public.signup_requests | 0 | 0 | yes |
| public.audit_log | 18 | 18 | yes |
| auth.users | 1 | 1 | yes |
| auth.identities | 1 | 1 | yes |
