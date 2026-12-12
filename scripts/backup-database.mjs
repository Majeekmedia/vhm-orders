/**
 * Database backup (data-safety).
 *
 * Takes a full logical backup of the VHM Orders database before any migration.
 * Uses `pg_dump` rather than a hand-written script: a custom dumper is code that
 * can be wrong, and the one time it is wrong is the one time you need the backup.
 *
 * Safety properties, in order of importance:
 *
 *   1. **Read-only.** `pg_dump` cannot modify the source database. This script never
 *      issues INSERT, UPDATE, DELETE, DROP or TRUNCATE against your data.
 *   2. **Verified, not assumed.** A dump that errored, or produced a file smaller
 *      than a plausible minimum, is deleted rather than left looking like a backup.
 *   3. **Restorable.** The dump is written in custom format and its table of
 *      contents is listed afterwards, which proves it parses.
 *   4. **Ignored by git.** `backups/` is git-ignored, so a dump containing customer
 *      phone numbers can never be committed.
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

/**
 * Resolve the connection string.
 *
 * `DATABASE_URL` in `.env.local` points at `db.<ref>.supabase.co`, which on this
 * project is **IPv6 only** — pg_dump cannot reach it from this machine. The
 * session pooler is IPv4 and accepts pg_dump, so it is derived here.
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
    // Session pooler (port 5432 on the pooler host) supports pg_dump; the
    // transaction pooler on 6543 does not, because it cannot hold a snapshot.
    //
    // The prefix is `aws-1` for this project, verified by connection test —
    // `aws-0` answers "tenant/user not found". Supabase allocates the prefix per
    // project, so it is configuration, not a constant.
    const poolerPrefix = process.env.SUPABASE_POOLER_PREFIX ?? 'aws-1-eu-west-1';
    return {
      url: `postgresql://postgres.${ref}:${password}@${poolerPrefix}.pooler.supabase.com:5432/postgres?sslmode=require`,
      source: `pooler ${poolerPrefix} for project ${ref}`,
    };
  }

  return { url: raw, source: 'DATABASE_URL as provided' };
}

function main() {
  const { url, source } = resolveDatabaseUrl();
  console.log(`Source: ${source}`);

  const backupsDir = join(process.cwd(), 'backups');
  if (!existsSync(backupsDir)) mkdirSync(backupsDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const fileName = `vhm-orders_${stamp}_${label}.dump`;
  const target = join(backupsDir, fileName);

  console.log(`Writing to backups/${fileName} …`);

  // Custom format (-Fc): compressed, and restorable selectively with pg_restore.
  // --no-owner / --no-privileges so the dump restores into a fresh project without
  // depending on Supabase's internal role names.
  const dump = spawnSync(
    'pg_dump',
    [
      `--dbname=${url}`,
      '--format=custom',
      '--no-owner',
      '--no-privileges',
      '--schema=public',
      '--file=' + target,
    ],
    { encoding: 'utf8', windowsHide: true },
  );

  if (dump.error) {
    console.error(`pg_dump could not run: ${dump.error.message}`);
    process.exit(1);
  }
  if (dump.status !== 0) {
    console.error(`pg_dump failed (exit ${dump.status}):`);
    console.error(dump.stderr?.trim() || '(no stderr)');
    // Never leave a half-written file that looks like a valid backup.
    if (existsSync(target)) unlinkSync(target);
    process.exit(1);
  }

  if (!existsSync(target)) {
    console.error('pg_dump reported success but produced no file. Treating as failure.');
    process.exit(1);
  }

  const size = statSync(target).size;
  const sizeKb = Math.round(size / 1024);

  // A near-empty database still produces a non-trivial archive because the schema
  // is included. Below 4 KB means something went wrong even on an empty schema.
  if (size < 4096) {
    console.error(`Backup is only ${sizeKb} KB, which is implausibly small. Deleting it.`);
    unlinkSync(target);
    process.exit(1);
  }

  // Prove the archive parses. A file that pg_restore cannot list is not a backup.
  const listing = spawnSync('pg_restore', ['--list', target], {
    encoding: 'utf8',
    windowsHide: true,
  });

  if (listing.status !== 0) {
    console.error('The dump could not be read back by pg_restore. Deleting it as unusable.');
    console.error(listing.stderr?.trim() || '');
    unlinkSync(target);
    process.exit(1);
  }

  const tableEntries = (listing.stdout.match(/TABLE DATA/g) ?? []).length;

  console.log(`\nBackup written to backups/${fileName}`);
  console.log(`  size         ${sizeKb} KB`);
  console.log(`  tables       ${tableEntries}`);
  console.log(`  verified     pg_restore --list succeeded`);
  console.log('\nThis file is git-ignored. Restore with:');
  console.log(`  pg_restore --dbname="<target>" --no-owner --no-privileges backups/${fileName}`);
}

main();
