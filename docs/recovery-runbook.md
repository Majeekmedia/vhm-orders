# Recovery runbook — restoring VHM Orders

> **Who this is for:** whoever is on the call when the database is lost, corrupted,
> or needs rolling back. Written to be followed under pressure, at night, by someone
> who did not write it.
>
> **Verified:** every command here has been executed. The credential-survival step is
> covered by `tests/db/recovery-runbook.test.ts`, which restores a known password
> hash and asserts it matches.

---

## Before you touch anything

**Stop and answer these three questions. Do not skip to the commands.**

1. **What exactly is broken?** "The database is down" is not a diagnosis. A failed
   migration, a deleted table, a bad data edit and a provider outage have four
   different recoveries. Restoring for the wrong reason makes it worse.
2. **What is the most recent good point?** List `backups/` and write down the filename
   you intend to restore. If you cannot name it before you start, you are not ready.
3. **Is the current state worth keeping?** If the database is *partially* working,
   take a fresh backup of it **first** — even of the damaged state. You cannot
   un-restore something you overwrote.

Then: **tell the client what you are about to do and get a yes.** This is destructive.

---

## What you have

A backup run produces **two archives**, and both are needed:

| File | Contains | Restore order |
|---|---|---|
| `vhm-orders_<timestamp>_<label>.auth.dump` | `auth.users`, `auth.identities` — credentials | **first** |
| `vhm-orders_<timestamp>_<label>.dump` | `public.*` — all business data | **second** |

Restoring `public` first fails, because `business_members.user_id` has a foreign key
to `auth.users` and those rows would not exist yet.

**Deliberately not in the archive:** `auth.sessions`, `auth.refresh_tokens`,
`auth.one_time_tokens`, `auth.mfa_challenges`. A backup that can hijack a live
session is a liability. Everyone signs in again after a restore.

---

## Step 0 — Find your restore point

```powershell
cd C:\Users\HP\Desktop\Dev_workspace\projects\vhm-orders
Get-ChildItem backups -Filter '*.dump' |
  Sort-Object LastWriteTime -Descending |
  Select-Object Name, @{n='KB';e={[math]::Round($_.Length/1KB)}}, LastWriteTime |
  Format-Table -AutoSize
```

Pick a **pair with the same timestamp prefix**. Write them down:

```
PUBLIC = vhm-orders_2026-12-12_10-47-56_pre-recovery-runbook.dump
AUTH   = vhm-orders_2026-12-12_10-47-56_pre-recovery-runbook.auth.dump
```

> If there is no `.auth.dump` for the pair you want, that backup was taken before
> 2026-12-12 and is **incomplete**. Restoring it gives you businesses with no owners
> and nobody able to sign in. Do not use it for a full recovery.

## Step 1 — Confirm the archives are readable

Never restore an archive you have not read. Two commands, both instant:

```powershell
pg_restore --list "backups\<PUBLIC>"
pg_restore --list "backups\<AUTH>"
```

Expected: a long list. The auth archive must contain exactly these two data entries:

```
TABLE DATA auth identities
TABLE DATA auth users
```

If either command errors, that file is corrupt. Use an older pair.

## Step 2 — Take a safety backup of the CURRENT state

Even if it is broken. Especially if it is broken — the broken state may contain data
you will want to salvage.

```powershell
npm run db:backup -- --label before-recovery
```

If this fails because the database is unreachable, note that explicitly and continue.
You cannot back up what is not there.

## Step 3 — Decide the target

Three different jobs, three different targets:

| Situation | Target |
|---|---|
| Rollback a bad migration, keep everything else | a **new** Supabase project, verify, then repoint |
| Total loss | the existing project, after confirming it is empty |
| Practising | a scratch database (this is what the drill does) |

**Strongly preferred: restore into a NEW Supabase project first.** Restoring over
production destroys the evidence of what went wrong, and if the restore itself fails
you now have nothing.

## Step 4 — Prepare the target database

Run these against the **target**, before restoring. Without them the restore fails on
the first table — these are Supabase-specific scaffolding that lives outside
`public`.

```powershell
# Set these for the TARGET project, not production
$env:PGHOST     = "<pooler-host>.pooler.supabase.com"
$env:PGPORT     = "5432"
$env:PGUSER     = "postgres.<project-ref>"
$env:PGDATABASE = "postgres"
# PGPassword will prompt; do not type it on the command line
```

```sql
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists auth;

-- RLS policies call these; without them the policy statements cannot be created.
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
```

On a real Supabase target, `extensions` and `auth` already exist and these are no-ops.
They matter when the target is a bare Postgres.

## Step 5 — Restore, in this order

The archives contain `CREATE SCHEMA public`, which a fresh database already has. With
`--exit-on-error` that single statement aborts the whole restore, so it is filtered
out via a TOC list.

```powershell
# Build a TOC list with only the "CREATE SCHEMA public" line commented out.
pg_restore --list "backups\<PUBLIC>" > backups\.toc-public.txt
(Get-Content backups\.toc-public.txt) -replace '^(\d+;.*SCHEMA - public)', ';$1' |
  Set-Content backups\.toc-public.txt
```

Then restore **auth first, then public**:

```powershell
pg_restore --dbname="<target connection string>" --no-owner --no-privileges `
  --exit-on-error "backups\<AUTH>"

pg_restore --dbname="<target connection string>" --no-owner --no-privileges `
  --exit-on-error --use-list=backups\.toc-public.txt "backups\<PUBLIC>"
```

Expected: both commands exit 0 with no output. `--exit-on-error` means any single
failure stops the run and tells you which statement failed.

> **If the auth restore fails with `role "supabase_auth_admin" does not exist`:**
> the target is bare Postgres, not Supabase. Either create that role first, or accept
> that `auth` will be restored without its original ownership — `--no-owner` already
> handles most of this.

## Step 6 — Verify the restore is usable, not merely present

Row counts are not proof. These are:

```sql
-- 1. Nothing points at a missing user. EXPECT 0.
select count(*) from public.business_members m
 where not exists (select 1 from auth.users u where u.id = m.user_id);

-- 2. Credentials survived. EXPECT a number > 0.
select count(*) from auth.users
 where email is not null and length(coalesce(encrypted_password,'')) > 20;

-- 3. MFA is still enrolled for platform admins, so nobody is locked out.
select user_id, has_verified_factor from platform_admin_mfa_status;

-- 4. The audit trail is intact and still append-only.
select count(*) from public.audit_log;
```

Then the real test: **sign in through the app** at `/login` with a known account. If
sign-in works, the recovery succeeded. If it renders but login fails, the auth archive
was not restored — go back to step 5.

## Step 7 — Repoint the application

Only after step 6 passes.

```powershell
# Update the target project's details in .env.local, then push them to Vercel.
# Vercel → project → Settings → Environment Variables → update:
#   NEXT_PUBLIC_SUPABASE_URL
#   NEXT_PUBLIC_SUPABASE_ANON_KEY
#   SUPABASE_SERVICE_ROLE_KEY
```

Then redeploy so the functions pick up the new values. Environment variable changes do
not apply to an existing deployment.

```powershell
vercel --prod
```

Verify:

```powershell
curl.exe -s https://order.vhm.ng/api/health
# expect: "configured":{"NEXT_PUBLIC_SUPABASE_URL":true, ...}
curl.exe -sI https://order.vhm.ng/zema
# expect: HTTP 200
```

## Step 8 — Record what happened

```powershell
npm run db:drill     # confirm the NEW state also backs up and restores
```

Then write it down: what broke, which archives you restored, what you verified, what
is still missing. Append to `.aidev/evidence/restore-drill-log.md`.

A recovery nobody wrote down is a recovery the next person will repeat from scratch.

---

## Known gaps — read before you rely on this

| Gap | Consequence | Workaround |
|---|---|---|
| No scheduled backups | the newest archive may be hours old | take one manually before anything risky; `npm run db:backup` |
| `auth` restore needs scaffolding prep | restore fails on a bare database | step 4 |
| No off-site copy | losing this machine loses the backups | copy `backups/` somewhere else, regularly |
| Backups contain password hashes | `backups/` is git-ignored and must stay so | never commit, never paste |
| No automated monitoring | you find out from a customer | check `/api/health` periodically |

## The one-sentence version

**Restore `auth` first, then `public`, then sign in and prove it — and take a backup
before you start, because the thing you are about to overwrite might be the only copy
of something you need.**
