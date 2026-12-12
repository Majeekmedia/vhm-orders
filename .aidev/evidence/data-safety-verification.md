# Data-safety verification — backup and restore

- **Date:** 2026-12-12
- **Requirement:** client instruction — *"never delete data without permission, and
  always back up before database updates"*
- **Environment:** live remote Supabase project `jiqkdceqjpqbgiknlqgk`

## Tally

```
passed: 7 · failed: 0 · blocked: 0
```

## What was built

| Script | Purpose |
|---|---|
| `scripts/backup-database.mjs` | Full `pg_dump` in custom format, read-only, verified by `pg_restore --list` |
| `scripts/verify-backup-restore.mjs` | Restores into a **scratch** database and compares row counts |
| `scripts/db-push-with-backup.mjs` | Runs the backup first and **aborts the migration if it fails** |

Available as `npm run db:backup`, `npm run db:verify-restore`, `npm run db:push`.

## Results

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Backup runs read-only | no writes to live data | `pg_dump` only issues SELECT | passed |
| 2 | Backup archive parses | `pg_restore --list` succeeds | 138 entries listed | passed |
| 3 | Backup contains every table | 11 tables | 11 tables | passed |
| 4 | Restore into scratch database succeeds | `--exit-on-error` clean | completed | passed |
| 5 | Row counts match live data | identical | see below | passed |
| 6 | Scratch database removed | gone | dropped | passed |
| 7 | **Migration aborts when backup fails** | no schema change | `MIGRATION ABORTED`, exit 1, database untouched | passed |

### Restore row-count comparison

```
Table                       live  restored
businesses                    1       1
roles                         5       5
role_permissions             60      60
business_members              0       0
venues                        0       0
service_points                0       0
platform_admins               1       1
audit_log                    14      14
RESTORE VERIFIED: every table count matches the live database.
```

### The gate, seen failing

Test 7 was proven by pointing the backup at a deliberately nonexistent pooler host:

```
STEP 1/2  Backup before migrating
pg_dump failed (exit 1):
MIGRATION ABORTED — the backup did not succeed.
Nothing was written to the database.
exit code: 1
```

No `supabase db push` ran. This is the difference between a habit and a gate: the
habit fails when someone is in a hurry, and a hurry is exactly when a migration is
most dangerous.

## What the restore test discovered

Restoring into a bare database revealed three Supabase dependencies that reading the
migration files would never have surfaced. Each one stops a real disaster recovery:

1. **`extensions` schema** — `service_points.qr_token` defaults to
   `extensions.gen_random_bytes(16)`. A bare database has no such schema.
2. **`auth` schema** — our foreign keys point at `auth.users`, which exists only
   inside a Supabase project. The dump deliberately excludes it (Supabase owns those
   credentials), so a real recovery needs `auth.users` recreated or restored
   separately.
3. **`auth.uid()` / `auth.jwt()`** — every RLS policy calls them, so policy
   statements cannot even be created without the stubs.

**Practical consequence for a real recovery**, recorded so it is known in advance:
restoring `public` alone is not sufficient. `auth.users` must be handled separately,
and that has to be planned before an incident rather than during one.

## A data-exposure bug found while doing this

`backups/` was **not** git-ignored when the first dump was written. Verified, not
assumed:

```
$ git status --short backups
?? backups/
```

That is git offering to commit a dump containing customer names, phone numbers and
business financial records. Fixed with `backups/` and `*.dump`, then re-verified:

- `git check-ignore -v backups` → `.gitignore:29:backups/`
- `git status --short backups` → empty
- `git status --short supabase/migrations` → still lists migrations

A bare `*.sql` rule was **not** used, because it would silently stop tracking the
schema migrations themselves.

## Verification state

| Item | State |
|---|---|
| Backup exists on disk | `backups/vhm-orders_2026-12-12_09-43-51_pre-mfa-compliance.dump` (62 KB, 11 tables) |
| Restore verified | yes, row counts match |
| Backups git-ignored | yes, verified with `git check-ignore` |
| Migration gate proven failing | yes |
| Scheduled/automatic backups | **not yet** — manual and pre-migration only |

## Not yet done

- **No scheduled backups.** Backups happen before migrations and on request. A daily
  automatic backup to Supabase Storage or off-site is not built.
- **No retention policy.** Old dumps are never pruned, so `backups/` grows without
  limit.
- **`auth.users` is outside the dump**, so a full disaster recovery has a gap that is
  documented above but not yet automated.
- Restore has been verified into a scratch database, **not** exercised against
  production as a drill.
