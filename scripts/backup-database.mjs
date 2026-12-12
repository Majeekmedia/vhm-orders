/**
 * Database backup (data-safety) — public schema **and** auth identity.
 *
 * Takes a full logical backup of the VHM Orders database before any migration.
 * Uses `pg_dump` rather than a hand-written script: a custom dumper is code that
 * can be wrong, and the one time it is wrong is the one time you need the backup.
 *
 * ## Why auth is included
 *
 * An earlier version backed up `public` only, on the assumption that `auth` was
 * inaccessible. That assumption was **wrong**, corrected by testing rather than
 * reasoning: the `postgres` role can read `auth.users` and `auth.identities`, and
 * both dump cleanly.
 *
 * Leaving them out meant a restore would recreate businesses with no owners,
 * because `business_members.user_id` points at user ids that would not exist. A
 * backup that cannot fully restore is not a backup.
 *
 * ## What is captured
 *
 *   public.*        — all tenant and platform data
 *   auth.users      — credentials (password hashes), emails, confirmation state
 *   auth.identities — provider identities
 *
 * Deliberately **excluded**: live session material. Backing up `auth.sessions` or
 * `auth.refresh_tokens` means a stolen backup can hijack a live session. Users can
 * always sign in again; a hijacked session is a breach.
 *
 * ## Safety properties, in order of importance
 *
 *   1. **Read-only.** `pg_dump` cannot modify the source database.
 *   2. **Verified, not assumed.** A dump that errored, or produced an implausibly
 *      small file, is deleted rather than left looking like a backup.
 *   3. **Restorable.** Each archive's table of contents is listed afterwards, which
 *      proves it parses.
 *   4. **Ignored by git.** `backups/` is git-ignored. These files now contain
 *      password hashes, so that matters more than it did before.
 *
 * Usage:
 *   node scripts/backup-database.mjs
 *   node scripts/backup-database.mjs --label before-mfa-migration
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from './lib/load-env.mjs';

loadEnv();

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

const label = arg('label', 'manual').replace(/[^a-z0-9-]/gi, '-');

/** Auth tables that are identity data and belong in a backup. */
const AUTH_TABLES = ['auth.users', 'auth.identities'];

/** Session material that must never be backed up. */
const AUTH_TABLES_EXCLUDED = [
  'auth.sessions',
  'auth.refresh_tokens',
  'auth.one_time_tokens',
  'auth.mfa_challenges',
  'auth.mfa_amr_claims',
];

/**
 * Resolve the connection string.
 *
 * `DATABASE_URL` points at `db.<ref>.supabase.co`, which on this project is **IPv6
 * only** — pg_dump cannot reach it from this machine. The session pooler is IPv4
 * and accepts pg_dump, so it is derived here.
 */
function resolveDatabaseUrl() {
  const raw = process.env.DATABASE_URL ?? '';
  if (raw === '') {
    throw new Error('DATABASE_URL is not set in .env.local');
  }

  const match = /@db\.([a-z0-9]+)\.supabase\.co/.exec(raw);
  if (match) {
    const ref = match[1];
    const password = /postgres:([^@]+)@/.exec(raw)?.[1] ?? '';
    // Session pooler (port 5432) supports pg_dump; the transaction pooler on 6543
    // does not, because it cannot hold a snapshot.
    //
    // The prefix is `aws-1` for this project, verified by connection test — `aws-0`
    // answers "tenant/user not found". Supabase allocates the prefix per project,
    // so it is configuration, not a constant.
    const poolerPrefix = process.env.SUPABASE_POOLER_PREFIX ?? 'aws-1-eu-west-1';
    return {
      url: `postgresql://postgres.${ref}:${password}@${poolerPrefix}.pooler.supabase.com:5432/postgres?sslmode=require`,
      source: `pooler ${poolerPrefix} for project ${ref}`,
    };
  }

  return { url: raw, source: 'DATABASE_URL as provided' };
}

/** Run pg_dump into `target`, returning the result rather than throwing. */
function dump(url, target, extraArgs) {
  return spawnSync(
    'pg_dump',
    [
      `--dbname=${url}`,
      '--format=custom',
      '--no-owner',
      '--no-privileges',
      `--file=${target}`,
      ...extraArgs,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
}

/** Verify an archive parses and count its tables. Returns null when unusable. */
function verifyArchive(target) {
  if (!existsSync(target)) return null;

  const size = statSync(target).size;
  // Below 1 KB means something went wrong even for an empty schema.
  if (size < 1024) return null;

  const listing = spawnSync('pg_restore', ['--list', target], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (listing.status !== 0) return null;

  return {
    sizeKb: Math.round(size / 1024),
    tables: (listing.stdout.match(/TABLE DATA/g) ?? []).length,
  };
}

function main() {
  const { url, source } = resolveDatabaseUrl();
  console.log(`Source: ${source}`);

  const backupsDir = join(process.cwd(), 'backups');
  if (!existsSync(backupsDir)) mkdirSync(backupsDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const baseName = `vhm-orders_${stamp}_${label}`;

  // ── Part 1: public schema (application data) ─────────────────────────────
  const publicTarget = join(backupsDir, `${baseName}.dump`);
  console.log(`Writing backups/${baseName}.dump (public schema) …`);

  const publicDump = dump(url, publicTarget, ['--schema=public']);

  if (publicDump.error) {
    console.error(`pg_dump could not run: ${publicDump.error.message}`);
    process.exit(1);
  }
  if (publicDump.status !== 0) {
    console.error(`pg_dump failed for the public schema (exit ${publicDump.status}):`);
    console.error((publicDump.stderr || '').trim() || '(no stderr)');
    // Never leave a half-written file that looks like a valid backup.
    if (existsSync(publicTarget)) unlinkSync(publicTarget);
    process.exit(1);
  }

  const publicInfo = verifyArchive(publicTarget);
  if (publicInfo === null) {
    console.error('The public archive failed verification. Deleting it.');
    if (existsSync(publicTarget)) unlinkSync(publicTarget);
    process.exit(1);
  }

  // ── Part 2: auth identity (users and identities) ─────────────────────────
  const authTarget = join(backupsDir, `${baseName}.auth.dump`);
  console.log(`Writing backups/${baseName}.auth.dump (auth.users, auth.identities) …`);

  const authDump = dump(url, authTarget, [
    '--schema=auth',
    ...AUTH_TABLES.map((t) => `--table=${t}`),
  ]);

  let authInfo = null;

  if (authDump.status !== 0) {
    /*
     * Auth backup failure is reported loudly but does not fail the whole run.
     *
     * Rationale: the public archive is still valid, and discarding it because auth
     * could not be read would leave the operator with nothing. But the run is marked
     * INCOMPLETE and exits non-zero so nobody believes they hold a full backup.
     */
    console.warn('');
    console.warn('WARNING: the auth backup did not succeed. This backup is INCOMPLETE.');
    console.warn((authDump.stderr || '').trim().slice(0, 400));
    console.warn('A restore from this set would recreate businesses with no owners.');
    if (existsSync(authTarget)) unlinkSync(authTarget);
  } else {
    authInfo = verifyArchive(authTarget);
    if (authInfo === null) {
      console.warn('');
      console.warn('WARNING: the auth archive failed verification and was deleted.');
      console.warn('This backup is INCOMPLETE.');
      if (existsSync(authTarget)) unlinkSync(authTarget);
    }
  }

  // ── Report ───────────────────────────────────────────────────────────────
  console.log('');
  console.log(`backups/${baseName}.dump`);
  console.log(`  size         ${publicInfo.sizeKb} KB`);
  console.log(`  tables       ${publicInfo.tables}`);
  console.log('  verified     pg_restore --list succeeded');

  if (authInfo !== null) {
    console.log(`backups/${baseName}.auth.dump`);
    console.log(`  size         ${authInfo.sizeKb} KB`);
    console.log(`  tables       ${authInfo.tables} (users, identities)`);
    console.log('  verified     pg_restore --list succeeded');
    console.log('');
    console.log('This set is COMPLETE: application data plus sign-in identity.');
  } else {
    console.log('');
    console.log('This set is INCOMPLETE: application data only, no sign-in identity.');
  }

  console.log('');
  console.log('Excluded on purpose (live session material, not backup material):');
  for (const table of AUTH_TABLES_EXCLUDED) console.log(`  ${table}`);

  console.log('');
  console.log('These files are git-ignored and now contain password hashes.');
  console.log('Restore with:');
  console.log(`  pg_restore --dbname="<target>" --no-owner --no-privileges backups/${baseName}.auth.dump`);
  console.log(`  pg_restore --dbname="<target>" --no-owner --no-privileges backups/${baseName}.dump`);

  if (authInfo === null) process.exit(1);
}

main();
