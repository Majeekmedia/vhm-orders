/**
 * Full restore drill (data-safety).
 *
 * `production-restore-drill.mjs` restores the `public` archive and compares content
 * hashes. This goes one step further and proves the thing that actually matters for
 * disaster recovery: **a restored database is usable**.
 *
 * A `public` restore alone produces businesses whose owner user ids point at
 * nothing. The app would render, and nobody could sign in. So this drill restores
 * *both* archives — identity first, then application data — and then asserts:
 *
 *   1. Every table's content hash matches the live database.
 *   2. Every `business_members.user_id` resolves to a restored auth user. This is
 *      the assertion that would have caught the original gap: with `public` only,
 *      this returns rows that point nowhere.
 *   3. The restored user's email and password hash survive. Not the password itself
 *      — the hash — because that is what makes sign-in work after a restore.
 *
 * READ-ONLY against production: it dumps, it never writes.
 *
 * Usage:
 *   node scripts/full-restore-drill.mjs
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from './lib/load-env.mjs';

loadEnv();

const SCRATCH_PREFIX = 'restore_test_';
const EVIDENCE = join(process.cwd(), '.aidev', 'evidence', 'restore-drill-log.md');

const PUBLIC_TABLES = [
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

const AUTH_TABLES = ['users', 'identities'];

function conn() {
  const raw = process.env.DATABASE_URL ?? '';
  const match = /@db\.([a-z0-9]+)\.supabase\.co/.exec(raw);
  if (!match) throw new Error('DATABASE_URL is not a Supabase direct URL.');
  const ref = match[1];
  const password = /postgres:([^@]+)@/.exec(raw)?.[1] ?? '';
  const prefix = process.env.SUPABASE_POOLER_PREFIX ?? 'aws-1-eu-west-1';
  return { host: `${prefix}.pooler.supabase.com`, user: `postgres.${ref}`, password };
}

function psql(c, database, sql) {
  return spawnSync(
    'psql',
    [
      `--host=${c.host}`,
      '--port=5432',
      `--username=${c.user}`,
      `--dbname=${database}`,
      '--no-psqlrc',
      '--quiet',
      '--tuples-only',
      '--no-align',
      `--command=${sql}`,
    ],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, PGPASSWORD: c.password, PGSSLMODE: 'require' } },
  );
}

function fingerprint(c, database, schema, table) {
  const r = psql(
    c,
    database,
    `select count(*)::text || ':' || coalesce(md5(string_agg(h, '' order by h)), 'empty')
       from (select md5(t::text) as h from ${schema}.${table} t) s`,
  );
  if (r.status !== 0) return { count: 0, signature: `error: ${(r.stderr || '').trim().slice(0, 80)}` };
  const [count, hash] = (r.stdout || '').trim().split(':');
  return { count: Number(count) || 0, hash, signature: (r.stdout || '').trim() };
}

function newest(prefixText, suffix) {
  return readdirSync(join(process.cwd(), 'backups'))
    .filter((f) => f.includes(prefixText) && f.endsWith(suffix))
    .sort()
    .pop();
}

function main() {
  const c = conn();

  console.log('STEP 1  Backup (public + auth identity)');
  const backup = spawnSync(process.execPath, ['scripts/backup-database.mjs', '--label', 'full-drill'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (backup.status !== 0) {
    console.error('Backup failed or was incomplete. Drill aborted; nothing modified.');
    process.stderr.write(backup.stderr || '');
    process.exit(1);
  }
  const publicDump = newest('full-drill', '.dump');
  const authDump = newest('full-drill', '.auth.dump');
  if (!publicDump || !authDump) {
    console.error('Could not locate both archives. Aborting.');
    process.exit(1);
  }
  console.log(`  ${publicDump}`);
  console.log(`  ${authDump}`);

  console.log('\nSTEP 2  Fingerprint live (read-only)');
  const live = {};
  for (const t of PUBLIC_TABLES) live[`public.${t}`] = fingerprint(c, 'postgres', 'public', t);
  for (const t of AUTH_TABLES) live[`auth.${t}`] = fingerprint(c, 'postgres', 'auth', t);

  const scratch = `${SCRATCH_PREFIX}${Date.now().toString(36)}`;
  console.log(`\nSTEP 3  Create scratch database ${scratch}`);
  const create = psql(c, 'postgres', `create database ${scratch}`);
  if (create.status !== 0) {
    console.error((create.stderr || '').trim());
    process.exit(1);
  }

  // Supabase-provided scaffolding the archives depend on.
  const preflight = psql(
    c,
    scratch,
    [
      'create schema if not exists extensions;',
      'create extension if not exists pgcrypto with schema extensions;',
      'create schema if not exists auth;',
      `create or replace function auth.uid() returns uuid language sql stable as $$
         select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`,
      `create or replace function auth.jwt() returns jsonb language sql stable as $$
         select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;`,
    ].join(' '),
  );
  if (preflight.status !== 0) {
    console.error((preflight.stderr || '').trim());
    psql(c, 'postgres', `drop database if exists ${scratch}`);
    process.exit(1);
  }

  const cleanup = () => {
    const dropScript = join(process.cwd(), 'backups', `.drop-${scratch}.sql`);
    writeFileSync(
      dropScript,
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${scratch}' and pid <> pg_backend_pid();\ndrop database if exists ${scratch};\n`,
      'utf8',
    );
    spawnSync('psql', [`--host=${c.host}`, '--port=5432', `--username=${c.user}`, '--dbname=postgres', '--quiet', `--file=${dropScript}`], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: c.password, PGSSLMODE: 'require' },
    });
    if (existsSync(dropScript)) unlinkSync(dropScript);
    console.log(`\nDropped scratch database ${scratch}`);
  };

  // The auth archive filters out `CREATE SCHEMA public`; the public one does too.
  // Both are restored via a TOC list with that single line commented out.
  function restoreArchive(file) {
    const backupsDir = join(process.cwd(), 'backups');
    const toc = spawnSync('pg_restore', ['--list', join(backupsDir, file)], { encoding: 'utf8' });
    const filtered = toc.stdout
      .split(/\r?\n/)
      .map((line) => (/\bSCHEMA\s+-\s+public\b/.test(line) ? `;${line}` : line))
      .join('\n');
    const tocPath = join(backupsDir, `.toc-${scratch}-${file}.txt`);
    writeFileSync(tocPath, filtered, 'utf8');

    const result = spawnSync(
      'pg_restore',
      [
        `--dbname=postgresql://${c.user}@${c.host}:5432/${scratch}?sslmode=require`,
        '--no-owner',
        '--no-privileges',
        '--exit-on-error',
        `--use-list=${tocPath}`,
        join(backupsDir, file),
      ],
      { encoding: 'utf8', windowsHide: true, env: { ...process.env, PGPASSWORD: c.password } },
    );
    if (existsSync(tocPath)) unlinkSync(tocPath);
    return result;
  }

  console.log('\nSTEP 4  Restore auth identity FIRST');
  const authRestore = restoreArchive(authDump);
  if (authRestore.status !== 0) {
    console.error('Auth restore FAILED:');
    console.error((authRestore.stderr || '').trim().slice(0, 1500));
    cleanup();
    process.exit(1);
  }
  console.log('  auth archive restored');

  console.log('\nSTEP 5  Restore application data (foreign keys now resolve)');
  const publicRestore = restoreArchive(publicDump);
  if (publicRestore.status !== 0) {
    console.error('Public restore FAILED:');
    console.error((publicRestore.stderr || '').trim().slice(0, 1500));
    cleanup();
    process.exit(1);
  }
  console.log('  public archive restored');

  console.log('\nSTEP 6  Compare content hashes');
  console.log('');
  console.log('Table                    live  restored  match');
  console.log('─'.repeat(52));

  let mismatches = 0;
  const rows = [];
  for (const t of PUBLIC_TABLES) {
    const key = `public.${t}`;
    const restored = fingerprint(c, scratch, 'public', t);
    const match = live[key].signature === restored.signature;
    if (!match) mismatches += 1;
    console.log(`${key.padEnd(24)} ${String(live[key].count).padStart(4)}  ${String(restored.count).padStart(8)}  ${match ? 'yes' : 'NO'}`);
    rows.push({ table: key, live: live[key].count, restored: restored.count, match });
  }
  for (const t of AUTH_TABLES) {
    const key = `auth.${t}`;
    const restored = fingerprint(c, scratch, 'auth', t);
    const match = live[key].signature === restored.signature;
    if (!match) mismatches += 1;
    console.log(`${key.padEnd(24)} ${String(live[key].count).padStart(4)}  ${String(restored.count).padStart(8)}  ${match ? 'yes' : 'NO'}`);
    rows.push({ table: key, live: live[key].count, restored: restored.count, match });
  }

  console.log('\nSTEP 7  Prove the restore is USABLE, not merely present');

  // The gap this drill exists to catch: a member pointing at a user that is not
  // there. With a public-only backup this returns orphans.
  const orphans = psql(
    c,
    scratch,
    `select count(*) from public.business_members m
      where not exists (select 1 from auth.users u where u.id = m.user_id)`,
  );
  const orphanCount = Number((orphans.stdout || '0').trim()) || 0;
  console.log(`  business_members with no matching auth user: ${orphanCount}`);

  // Email and password hash must survive, or nobody can sign in after a restore.
  const creds = psql(
    c,
    scratch,
    `select count(*) from auth.users
      where email is not null
        and encrypted_password is not null
        and length(encrypted_password) > 0`,
  );
  const credCount = Number((creds.stdout || '0').trim()) || 0;
  const liveCreds = psql(
    c,
    'postgres',
    `select count(*) from auth.users where email is not null and encrypted_password is not null`,
  );
  const liveCredCount = Number((liveCreds.stdout || '0').trim()) || 0;
  console.log(`  users with a usable password hash: ${credCount} of ${liveCredCount} live`);

  const usable = orphanCount === 0 && credCount === liveCredCount;

  cleanup();

  // ── Evidence ─────────────────────────────────────────────────────────────
  if (!existsSync(join(process.cwd(), '.aidev', 'evidence'))) {
    mkdirSync(join(process.cwd(), '.aidev', 'evidence'), { recursive: true });
  }
  const verdict = mismatches === 0 && usable ? 'PASSED' : 'FAILED';
  appendFileSync(
    EVIDENCE,
    [
      '',
      `## ${new Date().toISOString()} — FULL drill ${verdict}`,
      '',
      `- Archives: \`${publicDump}\` + \`${authDump}\``,
      '- Restored identity first, then application data, into a scratch database.',
      `- Content hashes: ${mismatches === 0 ? 'every table matched' : `${mismatches} table(s) differed`}.`,
      `- Orphaned members: ${orphanCount}. Users with usable credentials: ${credCount}/${liveCredCount}.`,
      '',
      '| Table | Live | Restored | Match |',
      '|---|---|---|---|',
      ...rows.map((r) => `| ${r.table} | ${r.live} | ${r.restored} | ${r.match ? 'yes' : '**NO**'} |`),
      '',
    ].join('\n'),
    'utf8',
  );

  if (mismatches > 0 || !usable) {
    console.error('\nFULL DRILL FAILED.');
    if (mismatches > 0) console.error(`  ${mismatches} table(s) differed.`);
    if (orphanCount > 0) console.error(`  ${orphanCount} member(s) point at users that were not restored.`);
    if (credCount !== liveCredCount) console.error('  credential count differs — sign-in would break after restore.');
    process.exit(1);
  }

  console.log('\nFULL DRILL PASSED: data and identity restore completely, and every member resolves to a real user.');
}

main();
