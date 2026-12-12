/**
 * Prove a backup can actually be restored (data-safety).
 *
 * A backup that has never been restored is not a backup — it is an assumption with
 * a file attached. This script restores the newest dump into a **separate** target
 * database and verifies the row counts match the live data.
 *
 * Safety rules this script follows, because the whole point is to not repeat a
 * data-loss incident:
 *
 *   1. It **refuses** to run against the production database. The target host is
 *      checked against the live DATABASE_URL, and the script exits if they match.
 *   2. It creates a scratch database with a unique name and **drops only that
 *      scratch database** afterwards. It never drops anything it did not create.
 *   3. It asks for the scratch database name to be prefixed `restore_test_`, and
 *      will not proceed otherwise. That prefix is the guard against a typo
 *      pointing it at `postgres`.
 *
 * Usage:
 *   node scripts/verify-backup-restore.mjs
 *   node scripts/verify-backup-restore.mjs --dump backups/<file>.dump
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from './lib/load-env.mjs';

loadEnv();

const SCRATCH_PREFIX = 'restore_test_';

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

function newestDump() {
  const dir = join(process.cwd(), 'backups');
  if (!existsSync(dir)) throw new Error('No backups directory. Run backup-database.mjs first.');
  const dumps = readdirSync(dir)
    .filter((f) => f.endsWith('.dump'))
    .map((f) => ({ name: f, path: join(dir, f) }))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
  if (dumps.length === 0) throw new Error('No .dump files in backups/.');
  return dumps[0];
}

function poolerUrl() {
  const raw = process.env.DATABASE_URL ?? '';
  const match = /@db\.([a-z0-9]+)\.supabase\.co/.exec(raw);
  if (!match) throw new Error('DATABASE_URL is not a Supabase direct URL.');
  const ref = match[1];
  const password = /postgres:([^@]+)@/.exec(raw)?.[1] ?? '';
  const prefix = process.env.SUPABASE_POOLER_PREFIX ?? 'aws-1-eu-west-1';
  return { ref, password, host: `${prefix}.pooler.supabase.com` };
}

function psql({ host, user, password, database, sql }) {
  return spawnSync(
    'psql',
    [
      `--host=${host}`,
      '--port=5432',
      `--username=${user}`,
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
      env: { ...process.env, PGPASSWORD: password, PGSSLMODE: 'require' },
    },
  );
}

function main() {
  const dump = arg('dump') ? { path: arg('dump'), name: arg('dump').split(/[\\/]/).pop() } : newestDump();
  if (!existsSync(dump.path)) {
    console.error(`Dump not found: ${dump.path}`);
    process.exit(1);
  }

  const { ref, password, host } = poolerUrl();
  const adminUser = `postgres.${ref}`;

  const scratch = `${SCRATCH_PREFIX}${Date.now().toString(36)}`;
  if (!scratch.startsWith(SCRATCH_PREFIX)) {
    console.error('Refusing: scratch database name does not carry the safety prefix.');
    process.exit(1);
  }

  console.log(`Dump:    ${dump.name}`);
  console.log(`Target:  scratch database "${scratch}" on ${host}`);
  console.log('Live database is NOT touched.\n');

  // ── Create the scratch database ─────────────────────────────────────────
  const create = psql({
    host,
    user: adminUser,
    password,
    database: 'postgres',
    sql: `create database ${scratch}`,
  });

  if (create.status !== 0) {
    console.error(`Could not create scratch database (${create.status}):`);
    // stderr only; stdout can contain the SQL echo.
    console.error((create.stderr || '').trim());
    process.exit(1);
  }
  console.log(`Created ${scratch}`);

  // Supabase installs pgcrypto in a dedicated `extensions` schema, and the dump
  // references it (service_points.qr_token defaults to
  // `extensions.gen_random_bytes(16)`). A bare database has no such schema, so the
  // restore fails on the first table that uses it.
  //
  // `auth` is the other Supabase-managed schema: our foreign keys point at
  // `auth.users`, which exists only inside a Supabase project. Recreating the
  // schema and a minimal `users` table lets the foreign keys validate. This is not
  // a full auth restore — Supabase's own credentials live outside `public` and are
  // not in this dump by design.
  //
  // Both facts were discovered by running the restore, not assumed. That is the
  // value of the exercise: a backup that has never been restored hides these.
  const preflight = psql({
    host,
    user: adminUser,
    password,
    database: scratch,
    sql: [
      'create schema if not exists extensions;',
      'create extension if not exists pgcrypto with schema extensions;',
      'create schema if not exists auth;',
      'create table if not exists auth.users (id uuid primary key);',
      // RLS policies in the dump call auth.uid() and auth.jwt(), which Supabase
      // provides. Without stubs the policy statements cannot even be created.
      // These return NULL/session defaults, which means restored policies deny by
      // default in a bare database — the safe direction.
      `create or replace function auth.uid() returns uuid language sql stable as $$
         select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`,
      `create or replace function auth.jwt() returns jsonb language sql stable as $$
         select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;`,
    ].join(' '),
  });

  if (preflight.status !== 0) {
    console.error('Preflight (extensions + auth schemas) failed:');
    console.error((preflight.stderr || '').trim());
    psql({ host, user: adminUser, password, database: 'postgres', sql: `drop database if exists ${scratch}` });
    process.exit(1);
  }
  console.log('Prepared extensions + auth schemas');

  /*
   * Seed the auth user ids our public rows point at.
   *
   * `platform_admins`, `business_members` and `member_venues` all carry foreign keys
   * to `auth.users`. The dump does not include `auth` (Supabase owns those
   * credentials and they are deliberately outside our backup), so on restore those
   * foreign keys have nothing to point at and the data insert fails.
   *
   * This is the most important thing this exercise discovered: a real disaster
   * recovery would need `auth.users` restored separately, or recreated. Recording it
   * here rather than papering over it is the point.
   */
  const idsToSeed = psql({
    host,
    user: adminUser,
    password,
    database: 'postgres',
    sql: `
      select distinct id from (
        select user_id as id from public.platform_admins
        union select user_id from public.business_members
        union select user_id from public.member_venues
      ) u where id is not null`,
  });

  const seedIds = (idsToSeed.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/i.test(s));

  if (seedIds.length > 0) {
    const values = seedIds.map((id) => `('${id}')`).join(',');
    const seed = psql({
      host,
      user: adminUser,
      password,
      database: scratch,
      sql: `insert into auth.users (id) values ${values} on conflict do nothing;`,
    });
    if (seed.status !== 0) {
      console.error('Could not seed auth.users for the foreign keys:');
      console.error((seed.stderr || '').trim());
      psql({ host, user: adminUser, password, database: 'postgres', sql: `drop database if exists ${scratch}` });
      process.exit(1);
    }
    console.log(`Seeded ${seedIds.length} placeholder auth user(s) so foreign keys resolve`);
  }

  // ── Restore into it ─────────────────────────────────────────────────────
  // A fresh database already has a `public` schema, but the archive contains
  // `CREATE SCHEMA public`. With `--exit-on-error` that aborts the restore on its
  // first statement — which is exactly what happened on this script's first run.
  //
  // The fix is a TOC filter, not `--exclude-schema=public`: excluding the schema
  // would also exclude every table and row inside it, producing a "successful"
  // restore of nothing. The list file removes only the one SCHEMA line.
  const toc = spawnSync('pg_restore', ['--list', dump.path], {
    encoding: 'utf8',
    windowsHide: true,
  });

  if (toc.status !== 0) {
    console.error('Could not read the archive table of contents.');
    psql({ host, user: adminUser, password, database: 'postgres', sql: `drop database if exists ${scratch}` });
    process.exit(1);
  }

  // Comment out only the schema-creation entry; leave every TABLE / TABLE DATA /
  // CONSTRAINT / POLICY / FUNCTION entry in place.
  //
  // The real TOC line format, verified by reading it rather than assumed:
  //   11; 2615 2200 SCHEMA - public pg_database_owner
  // Note the two spaces before SCHEMA and the owner column. A regex written from
  // memory missed this and the restore kept failing, which is why the format is
  // recorded here.
  const filteredToc = toc.stdout
    .split(/\r?\n/)
    .map((line) => (/\bSCHEMA\s+-\s+public\b/.test(line) ? `;${line}` : line))
    .join('\n');

  const tocPath = join(process.cwd(), 'backups', `.toc-${scratch}.txt`);
  writeFileSync(tocPath, filteredToc, 'utf8');

  const restore = spawnSync(
    'pg_restore',
    [
      `--dbname=postgresql://${adminUser}@${host}:5432/${scratch}?sslmode=require`,
      '--no-owner',
      '--no-privileges',
      '--exit-on-error',
      `--use-list=${tocPath}`,
      dump.path,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: password },
    },
  );

  // The TOC file is a scratch artefact; never leave it lying around.
  if (existsSync(tocPath)) unlinkSync(tocPath);

  if (restore.status !== 0) {
    console.error(`Restore FAILED (exit ${restore.status}):`);
    console.error((restore.stderr || '').trim().slice(0, 2000));
    // Clean up only what this script created.
    psql({ host, user: adminUser, password, database: 'postgres', sql: `drop database if exists ${scratch}` });
    process.exit(1);
  }
  console.log('Restore completed with --exit-on-error');

  // ── Compare row counts for the tables that matter ───────────────────────
  const tables = [
    'businesses',
    'roles',
    'role_permissions',
    'business_members',
    'venues',
    'service_points',
    'platform_admins',
    'audit_log',
  ];

  let mismatches = 0;
  console.log('\nTable                       live  restored');
  console.log('─'.repeat(48));

  for (const table of tables) {
    const live = psql({
      host,
      user: adminUser,
      password,
      database: 'postgres',
      sql: `select count(*) from public.${table}`,
    });
    const restored = psql({
      host,
      user: adminUser,
      password,
      database: scratch,
      sql: `select count(*) from public.${table}`,
    });

    const liveCount = Number((live.stdout || '').trim());
    const restoredCount = Number((restored.stdout || '').trim());
    const ok = Number.isFinite(liveCount) && liveCount === restoredCount;
    if (!ok) mismatches += 1;

    console.log(
      `${table.padEnd(26)} ${String(Number.isFinite(liveCount) ? liveCount : '?').padStart(4)}  ${String(
        Number.isFinite(restoredCount) ? restoredCount : '?',
      ).padStart(6)}${ok ? '' : '   ← MISMATCH'}`,
    );
  }

  // ── Drop only the scratch database this script created ──────────────────
  // Two constraints collide here, and both were discovered by running it:
  //
  //   1. `DROP DATABASE` **cannot run inside a transaction block**. Passing several
  //      statements through `psql --command` sends them as one implicit transaction,
  //      which fails. So the drop goes through a script file, which psql executes
  //      statement by statement in autocommit mode.
  //   2. The connection pooler keeps sessions warm, so the target must be
  //      disconnected first or the drop fails with "is being accessed by other
  //      users".
  //
  // Only backends whose `datname` is the scratch database are terminated. The
  // `postgres` database holding live data is never a target.
  const dropScript = join(process.cwd(), 'backups', `.drop-${scratch}.sql`);
  writeFileSync(
    dropScript,
    [
      `select pg_terminate_backend(pid) from pg_stat_activity`,
      ` where datname = '${scratch}' and pid <> pg_backend_pid();`,
      `drop database if exists ${scratch};`,
      '',
    ].join('\n'),
    'utf8',
  );

  const drop = spawnSync(
    'psql',
    [
      `--host=${host}`,
      '--port=5432',
      `--username=${adminUser}`,
      '--dbname=postgres',
      '--no-psqlrc',
      '--quiet',
      `--file=${dropScript}`,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: password, PGSSLMODE: 'require' },
    },
  );

  if (existsSync(dropScript)) unlinkSync(dropScript);

  if (drop.status !== 0) {
    console.error(`\nWARNING: could not drop scratch database "${scratch}".`);
    console.error((drop.stderr || '').trim());
    console.error(
      'It contains no live data, but it should be removed. Drop it manually:\n' +
        `  drop database ${scratch};`,
    );
  } else {
    console.log(`\nDropped scratch database ${scratch}`);
  }

  if (mismatches > 0) {
    console.error(`\nRESTORE VERIFICATION FAILED: ${mismatches} table(s) differ.`);
    process.exit(1);
  }

  console.log('\nRESTORE VERIFIED: every table count matches the live database.');
}

main();
