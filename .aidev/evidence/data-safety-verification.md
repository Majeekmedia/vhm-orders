# Data-safety verification — backup and restore

- **Date:** 2026-12-12
- **Requirement:** client instruction — *"never delete data without permission, and
  always back up before database updates"*
- **Environment:** live remote Supabase project `jiqkdceqjpqbgiknlqgk`

## Tally

```
passed: 11 · failed: 0 · blocked: 0
```

## What was built

| Script | Purpose |
|---|---|
| `scripts/backup-database.mjs` | `pg_dump` of **public + auth identity**, read-only, both archives verified |
| `scripts/verify-backup-restore.mjs` | Restores into a **scratch** database and compares row counts |
| `scripts/full-restore-drill.mjs` | Full cycle: dump → restore identity → restore data → hash compare → prove usable |
| `scripts/prune-backups.mjs` | Retention with a no-delete floor and protected labels |
| `scripts/db-push-with-backup.mjs` | Backup first; **aborts the migration if the backup fails** |
| `scripts/lib/backup-gate.mjs` | `requireBackup(label)` — shared gate for **every destructive `--apply`** (see below) |

Available as `npm run db:backup`, `db:verify-restore`, `db:drill`, `db:prune`, `db:push`.

## Correction (2026-12-21) — the backup rule applied to migrations, not to deletes

The rule said "always back up before deleting", but only `db:push` enforced it.
`purge-test-orders.mjs --apply`, `purge-test-data.mjs --apply`,
`create-business-owner.mjs --apply`, `seed-demo-photos.mjs --apply` and
`seed-extras.mjs --apply` would all write with **no backup at all** — the rule lived
as a habit, and a habit fails when someone is in a hurry.

Now every destructive `--apply` calls `requireBackup(label)` from
`scripts/lib/backup-gate.mjs` *after* the dry-run guard and *before* any write. It
runs `scripts/backup-database.mjs --label <label>` and **exits 1 if that fails**,
so nothing is deleted or overwritten without a complete, verified
`backups/..._before-*.dump`.

Proof (the gate seen failing, same technique as test 7):

```
BACKUP GATE — a verified backup is required before this action.
  label : gate-selftest
Writing backups/..._gate-selftest.dump (public schema) ...
pg_dump failed ... Connection refused
ABORTED — the backup did not succeed. Nothing was deleted or changed.
exit code: 1
```

Covered by `tests/unit/backup-gate.test.ts` (6 tests): abort on non-zero, abort when
the backup could not run (`status: null`), proceed only on exit 0, the label is passed
through, labels are slugified, and `backupFailed` classification.

`prune-backups.mjs` now also protects the `before-*` label family, so a backup taken
to guard a delete is never pruned by retention.

## Correction — auth IS backupable

An earlier version of this document said `auth.users` was outside the dump and that a
full recovery had a gap. **That was wrong, and it was my assumption rather than a
tested fact.**

Verified directly against the live database:

```
select count(*) from auth.users;       -> 1        (readable)
select count(*) from auth.identities;  -> 1        (readable)
pg_dump --schema=auth --table=auth.users --table=auth.identities
  -> exit 0, 17 KB, 2 TABLE DATA entries
```

Backups are now **two archives per run**, and the drill restores both.

### What is included, and what is deliberately not

| Included | Why |
|---|---|
| `public.*` | all tenant and platform data |
| `auth.users` | password hashes, emails, confirmation state — without these nobody can sign in after a restore |
| `auth.identities` | provider identities |

| Excluded | Why |
|---|---|
| `auth.sessions` | live session material — a stolen backup could hijack a session |
| `auth.refresh_tokens` | same |
| `auth.one_time_tokens` | same |
| `auth.mfa_challenges` | same |
| `auth.mfa_amr_claims` | same |

Users can always sign in again. A hijacked live session is a breach, so session
material is excluded on purpose, not by oversight.

## Known gap — no off-site copy (OPEN)

**Decision 2026-12-12:** the owner deferred this. Recorded here so it does not
quietly disappear.

Every backup currently exists in exactly one place: `backups/` on this laptop.

| Protects against | Does NOT protect against |
|---|---|
| a bad migration | disk failure |
| an accidental `DELETE` | theft |
| a wrong `pg_dump` flag | fire, flood |
| a coding mistake by an agent | ransomware |

The backup system as built answers "I broke the data". It does not answer "I lost
the machine". Those are different failures and only the first one is covered.

Size is not the obstacle: a full backup pair is **~0.08 MB**. Cost is effectively
zero on any provider.

Options assessed:

| Destination | Cost | Setup | Verdict |
|---|---|---|---|
| OneDrive (already installed, 5.8 MB used) | free | none | viable now; personal account holding customer password hashes |
| Private S3 / Cloudflare R2 | ~free at this size | install rclone, create bucket + keys | correct long-term |
| External drive | one-off | none | protects against disk failure only; requires being plugged in |

Nothing was uploaded. The DB currently holds demo data, but the moment a real
business is provisioned its data inherits this gap.

**Do not consider data safety complete until this is closed.**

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
| 8 | Prune defaults to dry run | nothing deleted | `DRY RUN` printed | passed |
| 9 | Prune never deletes the only backup | kept | `Nothing to delete` | passed |
| 10 | Prune never deletes a protected label | kept | 12/12 survived at 90 days | passed |
| 11 | **Production drill fingerprint detects a changed value** | hash differs, count same | differed | passed |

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

### 2026-12-21 — leaked-order cleanup (the delete this gate was built for)

The Playwright E2E run left 96 test orders on the demo tenant `zema` (cascade of
`order_status_events` was refused before migration 20261230000000). Cleaned with
`node scripts/purge-test-orders.mjs --apply`:

- backup taken first: `backups/vhm-orders_2026-12-21_16-19-33_before-leaked-order-cleanup.dump` (264 KB)
- dry run showed `Orders on zema: 96 / will delete: 96 / will skip: 0` and the explicit list
- user approved in writing, then `Deleted 96 order(s); 0 failed.`
- verified: re-run dry run shows `Orders on zema: 0`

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
| Retention policy | yes, with a no-delete safety floor |
| Production restore drill | **passed** — 10 tables matched by count and content hash |
| Scheduled/automatic backups | **not yet** — manual and pre-migration only (client deferred) |

## Retention policy

`npm run db:prune` — dry run by default; deleting requires `--apply`.

Rules, in priority order, each tested:

| Rule | Why | Test result |
|---|---|---|
| Dry run unless `--apply` | Deleting backups is irreversible | prints `DRY RUN — nothing will be deleted` |
| Never delete the newest N (`--keep`, default 10) | The most recent backup is the one you reach for | with 16 dumps, 6 deleted, 10 kept |
| Never delete the only backup | A retention bug must not empty the folder | `--keep 1 --days 1` on a single dump: `Nothing to delete` |
| Never delete a protected label (`pre-migration`, `manual`, `pre-release`) | A labelled dump is a deliberate checkpoint | 12 dumps at 90 days old all survived |
| Only files matching our own naming pattern | A broad glob could match migrations | regex is `vhm-orders_<date>_<time>_<label>.dump` |
| Assert the newest is not in the delete set | The whole script exists to protect backups | would abort with exit 1 if it ever happened |

## Production restore drill

`npm run db:drill` — the check a scratch restore of a fresh dump cannot make:
**does the backup restore into something usable?**

It restores identity **first**, then application data so foreign keys resolve, then
compares content hashes, then proves the result works.

```
Table                    live  restored  match
public.businesses           1         1  yes
public.roles                5         5  yes
public.role_permissions    60        60  yes
public.business_members     1         1  yes
public.platform_admins      1         1  yes
public.audit_log           18        18  yes
auth.users                  1         1  yes
auth.identities             1         1  yes

business_members with no matching auth user: 0
users with a usable password hash: 1 of 1 live
FULL DRILL PASSED
```

Each drill appends a dated entry to `.aidev/evidence/restore-drill-log.md`.

### The assertion that would have caught the original gap

The drill checks that every `business_members.user_id` resolves to a restored auth
user. With a `public`-only backup that count is non-zero — proven by simulating it:

```
orphans detected in a public-only restore: 1
```

So the drill does not merely pass; it is **sensitive to the exact failure** this
milestone fixed.

### Why hashes and not counts

A count-only comparison passes when the wrong rows are present in the right number.
`tests/db/drill-sensitivity.test.ts` proves the fingerprint is sensitive: it renames
one business, then asserts the **row count is unchanged** while the **hash differs**.
Without that test the drill's "match" column would be decoration.

The fingerprint sorts rows before hashing (`string_agg(h, '' order by h)`) so
physical row order cannot produce a false mismatch.

## Recovery runbook — every command executed, not just written

`docs/recovery-runbook.md` is the procedure for an actual outage. A runbook with
untested commands is worse than none, because it is trusted. So each step was run:

| # | Runbook step | Verified how | Result |
|---|---|---|---|
| 1 | Find a restore point | listed `backups/` and matched archive pairs | 3 pairs present |
| 2 | Confirm archives readable | `pg_restore --list` on both | auth shows exactly `TABLE DATA auth users` + `identities` |
| 4 | Prepare target scaffolding | ran the `extensions`/`auth`/`auth.uid()` SQL | succeeds |
| 5 | TOC filter command | ran the exact PowerShell from the doc | 1 schema line commented, **11 data entries intact** |
| 6 | Verification SQL | ran all four queries against live | orphaned members 0 · usable credentials 2 · MFA view 1 · audit 20 |
| 5–6 | **Credentials survive restore** | `tests/db/recovery-runbook.test.ts` | restored `encrypted_password` **matches the original byte for byte** |

That last row is the one that matters. A restore producing correct row counts but
broken password hashes is a failed recovery — everyone would be locked out. The test
creates a user with a known password, backs up, restores, and asserts the hash is
identical.

### The discovery that changed the runbook

Listing the archives before writing the procedure showed that **all three existing
backups had no `.auth.dump`** — they predated the fix. A runbook written against them
would have described a full recovery that could not actually be performed.

The runbook now states this explicitly at step 0: *if there is no `.auth.dump` for the
pair you want, that backup is incomplete — do not use it for a full recovery.*

## Not yet done

- **No scheduled backups.** Backups happen before migrations and on request. The
  client has deferred this deliberately.
- The drill and the runbook have been exercised repeatedly against the live dataset,
  but not during an actual outage, and not yet by a second person following the
  runbook cold.
- **No off-site copy.** The archives live only on this machine. Losing the machine
  loses the backups — which defeats the purpose. Copying `backups/` elsewhere is a
  manual step today and is called out in the runbook's gaps table.
