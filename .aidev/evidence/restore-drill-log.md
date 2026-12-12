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
