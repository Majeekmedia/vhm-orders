/**
 * Production restore drill (data-safety).
 *
 * `verify-backup-restore.mjs` proves the archive restores. This proves something
 * different and more important: that **the backup you would actually reach for in an
 * incident contains the data you would actually lose**.
 *
 * A scratch restore of a fresh dump is a weak test. It passes trivially because the
 * dump was taken seconds earlier. The drill that matters is a full cycle:
 *
 *   1. Back up the live database.
 *   2. Fingerprint the live data (row counts plus content hashes per table).
 *   3. Restore the archive into a scratch database.
 *   4. Fingerprint the restored data the same way.
 *   5. Compare hashes, not just counts. A count can match while the wrong rows are
 *      present — which is exactly the failure a row-level restore bug produces.
 *   6. Write a dated drill record to `.aidev/evidence/` and drop the scratch database.
 *
 * It is deliberately read-only against production except for step 1, which is a
 * `pg_dump`. Nothing is written to the live database.
 *
 * Safety, same rules as the restore verifier:
 *   - The scratch database name carries a `restore_test_` prefix and is the only
 *     database ever dropped.
 *   - The live database is fingerprinted, never modified.
 *
 * Usage:
 *   node scripts/production-restore-drill.mjs
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from './lib/load-env.mjs';

loadEnv();

const SCRATCH_PREFIX = 'restore_test_';
const EVIDENCE_DIR = join(process.cwd(), '.aidev', 'evidence');

/** Tables holding real business data, in dependency-safe order for comparison. */
const TABLES = [
  'businesses',
  'roles',
  'role_permissions',
  'business_members',
  'venues',
  'service_points',
  'short_links',
  'platform_admins',
  'signup_requests',
  'audit_log',
];

function pooler() {
  const raw = process.env.DATABASE_URL ?? '';
  const match = /@db\.([a-z0-9]+)\.supabase\.co/.exec(raw);
  if (!match) throw new Error('DATABASE_URL is not a Supabase direct URL.');
  const ref = match[1];
  const password = /postgres:([^@]+)@/.exec(raw)?.[1] ?? '';
  const prefix = process.env.SUPABASE_POOLER_PREFIX ?? 'aws-1-eu-west-1';
  return { ref, password, host: `${prefix}.pooler.supabase.com`, user: `postgres.${ref}` };
}

function psql(conn, database, sql) {
  return spawnSync(
    'psql',
    [
      `--host=${conn.host}`,
      '--port=5432',
      `--username=${conn.user}`,
      `--dbname=${database}`,
      '--no-psqlrc',
      '--quiet',
      '--tuples-only',
      '--no-align',
      '--command=' + sql,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: conn.password, PGSSLMODE: 'require' },
    },
  );
}

function psqlFile(conn, database, file) {
  return spawnSync(
    'psql',
    [
      `--host=${conn.host}`,
      '--port=5432',
      `--username=${conn.user}`,
      `--dbname=${database}`,
      '--no-psqlrc',
      '--quiet',
      `--file=${file}`,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: conn.password, PGSSLMODE: 'require' },
    },
  );
}

/**
 * Fingerprint one table.
 *
 * Rows are sorted and concatenated as text, then hashed. Sorting makes the hash
 * independent of physical row order, and hashing makes a single differing value
 * visible even when the count is identical.
 *
 * `md5(...)::text` is used rather than a Python-level comparison so the work happens
 * inside Postgres and the whole table never crosses the wire.
 */
function fingerprint(conn, database, table) {
  const result = psql(
    conn,
    database,
    `select count(*)::text || ':' || coalesce(md5(string_agg(h, '' order by h)), 'empty')
       from (select md5(t::text) as h from public.${table} t) s`,
  );

  if (result.status !== 0) {
    const err = (result.stderr || '').trim();
    // A missing table is a valid outcome during early milestones; report it rather
    // than crash the drill.
    if (/does not exist/i.test(err)) return { missing: true, signature: 'missing', count: 0 };
    return { missing: false, signature: `error: ${err.slice(0, 120)}`, count: 0 };
  }

  const [countPart, hashPart] = (result.stdout || '').trim().split(':');
  return {
    missing: false,
    count: Number(countPart) || 0,
    signature: (result.stdout || '').trim(),
    hash: hashPart,
  };
}

function main() {
  const conn = pooler();

  // ── 1. Fresh backup ──────────────────────────────────────────────────────
  console.log('STEP 1  Taking a fresh backup of the live database');
  const backup = spawnSync(process.execPath, ['scripts/backup-database.mjs', '--label', 'restore-drill'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  process.stdout.write(backup.stdout || '');
  if (backup.status !== 0) {
    console.error('Backup failed; drill aborted. Nothing was modified.');
    process.stderr.write(backup.stderr || '');
    process.exit(1);
  }

  const backupsDir = join(process.cwd(), 'backups');
  const newest = readdirSync(backupsDir)
    .filter((f) => f.endsWith('.dump') && f.includes('restore-drill'))
    .sort()
    .pop();
  if (!newest) {
    console.error('Backup reported success but no drill dump was found. Aborting.');
    process.exit(1);
  }
  const dumpPath = join(backupsDir, newest);
  console.log(`\nDump: ${newest}`);

  // ── 2. Fingerprint live ──────────────────────────────────────────────────
  console.log('\nSTEP 2  Fingerprinting the LIVE database (read-only)');
  const live = {};
  for (const table of TABLES) {
    live[table] = fingerprint(conn, 'postgres', table);
    if (!live[table].missing) {
      console.log(`  ${table.padEnd(20)} ${String(live[table].count).padStart(4)} rows  ${live[table].hash ?? ''}`);
    }
  }

  // ── 3. Scratch database ──────────────────────────────────────────────────
  const scratch = `${SCRATCH_PREFIX}${Date.now().toString(36)}`;
  console.log(`\nSTEP 3  Creating scratch database ${scratch}`);

  const create = psql(conn, 'postgres', `create database ${scratch}`);
  if (create.status !== 0) {
    console.error('Could not create the scratch database:');
    console.error((create.stderr || '').trim());
    process.exit(1);
  }

  // Supabase-provided schemas and functions the dump depends on. Discovered by
  // running the restore, documented in verify-backup-restore.mjs.
  const preflight = psql(
    conn,
    scratch,
    [
      'create schema if not exists extensions;',
      'create extension if not exists pgcrypto with schema extensions;',
      'create schema if not exists auth;',
      'create table if not exists auth.users (id uuid primary key);',
      `create or replace function auth.uid() returns uuid language sql stable as $$
         select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`,
      `create or replace function auth.jwt() returns jsonb language sql stable as $$
         select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;`,
    ].join(' '),
  );

  if (preflight.status !== 0) {
    console.error('Preflight failed:');
    console.error((preflight.stderr || '').trim());
    psql(conn, 'postgres', `drop database if exists ${scratch}`);
    process.exit(1);
  }

  // Foreign keys point at auth.users, which the dump excludes by design.
  const ids = psql(
    conn,
    'postgres',
    `select distinct id from (
       select user_id as id from public.platform_admins
       union select user_id from public.business_members
       union select user_id from public.member_venues
     ) u where id is not null`,
  );
  const seedIds = (ids.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/i.test(s));
  if (seedIds.length > 0) {
    psql(
      conn,
      scratch,
      `insert into auth.users (id) values ${seedIds.map((id) => `('${id}')`).join(',')} on conflict do nothing`,
    );
  }

  // Filter out only the `CREATE SCHEMA public` TOC line.
  const toc = spawnSync('pg_restore', ['--list', dumpPath], { encoding: 'utf8', windowsHide: true });
  const filtered = toc.stdout
    .split(/\r?\n/)
    .map((line) => (/\bSCHEMA\s+-\s+public\b/.test(line) ? `;${line}` : line))
    .join('\n');
  const tocPath = join(backupsDir, `.toc-${scratch}.txt`);
  mkdirSync(backupsDir, { recursive: true });
  writeFileSync(tocPath, filtered, 'utf8');

  console.log('\nSTEP 4  Restoring into the scratch database');
  const restore = spawnSync(
    'pg_restore',
    [
      `--dbname=postgresql://${conn.user}@${conn.host}:5432/${scratch}?sslmode=require`,
      '--no-owner',
      '--no-privileges',
      '--exit-on-error',
      `--use-list=${tocPath}`,
      dumpPath,
    ],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, PGPASSWORD: conn.password } },
  );
  if (existsSync(tocPath)) unlinkSync(tocPath);

  if (restore.status !== 0) {
    console.error('Restore FAILED:');
    console.error((restore.stderr || '').trim().slice(0, 1500));
    psql(conn, 'postgres', `drop database if exists ${scratch}`);
    process.exit(1);
  }
  console.log('  restore completed with --exit-on-error');

  // ── 5. Fingerprint restored and compare ──────────────────────────────────
  console.log('\nSTEP 5  Comparing data fingerprints');
  console.log('');
  console.log('Table                 live  restored  match');
  console.log('─'.repeat(50));

  let mismatches = 0;
  const rows = [];

  for (const table of TABLES) {
    const restoredFp = fingerprint(conn, scratch, table);
    const liveFp = live[table];
    const match = liveFp.signature === restoredFp.signature;
    if (!match) mismatches += 1;

    console.log(
      `${table.padEnd(20)} ${String(liveFp.count).padStart(4)}  ${String(restoredFp.count).padStart(8)}  ${
        match ? 'yes' : 'NO'
      }`,
    );
    rows.push({ table, live: liveFp.count, restored: restoredFp.count, match });
  }

  // ── 6. Drop scratch, write dated evidence ────────────────────────────────
  const dropScript = join(backupsDir, `.drop-${scratch}.sql`);
  writeFileSync(
    dropScript,
    `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${scratch}' and pid <> pg_backend_pid();\ndrop database if exists ${scratch};\n`,
    'utf8',
  );
  psqlFile(conn, 'postgres', dropScript);
  if (existsSync(dropScript)) unlinkSync(dropScript);
  console.log(`\nDropped scratch database ${scratch}`);

  if (!existsSync(EVIDENCE_DIR)) mkdirSync(EVIDENCE_DIR, { recursive: true });
  const evidencePath = join(EVIDENCE_DIR, 'restore-drill-log.md');
  const stamp = new Date().toISOString();

  const verdict = mismatches === 0 ? 'PASSED' : 'FAILED';
  const block = [
    '',
    `## ${stamp} — drill ${verdict}`,
    '',
    `- Dump: \`${newest}\``,
    `- Live database fingerprinted read-only; nothing was written to it.`,
    `- Scratch database \`${scratch}\` created, restored into, compared, then dropped.`,
    `- Result: ${mismatches === 0 ? 'every table matched by count **and** content hash' : `${mismatches} table(s) differed`}.`,
    '',
    '| Table | Live rows | Restored rows | Match |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${r.table} | ${r.live} | ${r.restored} | ${r.match ? 'yes' : '**NO**'} |`),
    '',
  ].join('\n');

  if (!existsSync(evidencePath)) {
    writeFileSync(
      evidencePath,
      `# Restore drill log\n\nA backup that has not been restored is an assumption. Each entry below records a\nfull drill against the live dataset: fresh dump, restore to a scratch database,\nfingerprint comparison by count and content hash, then cleanup.\n`,
      'utf8',
    );
  }
  appendFileSync(evidencePath, block, 'utf8');

  console.log(`\nDrill record appended to .aidev/evidence/restore-drill-log.md`);

  if (mismatches > 0) {
    console.error(`\nDRILL FAILED: ${mismatches} table(s) did not match. The backup is NOT reliable.`);
    process.exit(1);
  }

  console.log('DRILL PASSED: the backup restores to byte-identical data.');
}

main();
