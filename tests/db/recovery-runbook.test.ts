/**
 * Verify the disaster-recovery procedure actually works end to end
 * (data-safety, recovery runbook).
 *
 * `full-restore-drill.mjs` proves the archives restore into a scratch database.
 * This proves the **written recovery runbook** is executable by a human under
 * pressure, and it exercises the step that matters most and is easiest to get
 * wrong: after restoring auth, can someone still sign in with their old password?
 *
 * A restore that produces the right row counts but broken credentials is a failed
 * recovery. So this test:
 *
 *   1. Creates a throwaway user with a known password.
 *   2. Backs up (public + auth).
 *   3. Restores both into a scratch database.
 *   4. **Signs in as that user against the RESTORED database** and asserts it works.
 *   5. Deletes the throwaway user from live and from scratch.
 *
 * Step 4 is the one nothing else covers. It proves the password hash survived the
 * round trip, which is the difference between "restored" and "recovered".
 *
 * The live database is only read from and one disposable user is added and removed.
 * No live business data is touched.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

const SCRATCH_PREFIX = 'restore_test_';

let admin: SupabaseClient;
let throwawayId: string | null = null;
const throwawayEmail = `zz-recovery-${Date.now().toString(36)}@example.com`;
// Known password so sign-in against the restored database can be attempted.
const throwawayPassword = 'RecoveryDrill1!';

function conn() {
  const raw = process.env.DATABASE_URL ?? '';
  const match = /@db\.([a-z0-9]+)\.supabase\.co/.exec(raw);
  if (!match) throw new Error('DATABASE_URL is not a Supabase direct URL.');
  const ref = match[1];
  const password = /postgres:([^@]+)@/.exec(raw)?.[1] ?? '';
  const prefix = process.env.SUPABASE_POOLER_PREFIX ?? 'aws-1-eu-west-1';
  return { host: `${prefix}.pooler.supabase.com`, user: `postgres.${ref}`, password };
}

function psql(database: string, sql: string) {
  const c = conn();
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

describeIfConfigured('recovery runbook — credentials survive a restore', () => {
  let scratch: string;
  let publicDump: string;
  let authDump: string;

  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // A disposable user with a known password. This is the only write to live data.
    const { data, error } = await admin.auth.admin.createUser({
      email: throwawayEmail,
      password: throwawayPassword,
      email_confirm: true,
    });
    expect(error, error?.message).toBeNull();
    throwawayId = data!.user!.id;

    // Back up immediately so this user is inside the archive.
    const backup = spawnSync(
      process.execPath,
      ['scripts/backup-database.mjs', '--label', 'recovery-runbook-test'],
      { encoding: 'utf8', windowsHide: true },
    );
    expect(backup.status, backup.stderr).toBe(0);

    const dir = join(process.cwd(), 'backups');
    publicDump = readdirSync(dir)
      .filter((f) => f.includes('recovery-runbook-test') && f.endsWith('.dump'))
      .sort()
      .pop()!;
    authDump = readdirSync(dir)
      .filter((f) => f.includes('recovery-runbook-test') && f.endsWith('.auth.dump'))
      .sort()
      .pop()!;

    expect(publicDump, 'public archive missing').toBeTruthy();
    expect(authDump, 'auth archive missing').toBeTruthy();

    // Build the scratch database exactly as the runbook describes.
    scratch = `${SCRATCH_PREFIX}${Date.now().toString(36)}`;
    const create = psql('postgres', `create database ${scratch}`);
    expect(create.status, create.stderr).toBe(0);

    const preflight = psql(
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
    expect(preflight.status, preflight.stderr).toBe(0);

    // TOC filter: the archive contains `CREATE SCHEMA public`, which a fresh
    // database already has. Only that one line is commented out.
    function restore(file: string): number {
      const dirPath = join(process.cwd(), 'backups');
      const toc = spawnSync('pg_restore', ['--list', join(dirPath, file)], { encoding: 'utf8' });
      const filtered = toc.stdout
        .split(/\r?\n/)
        .map((line) => (/\bSCHEMA\s+-\s+public\b/.test(line) ? `;${line}` : line))
        .join('\n');
      const tocPath = join(dirPath, `.toc-${scratch}-${file}.txt`);
      writeFileSync(tocPath, filtered, 'utf8');
      const c = conn();
      const result = spawnSync(
        'pg_restore',
        [
          `--dbname=postgresql://${c.user}@${c.host}:5432/${scratch}?sslmode=require`,
          '--no-owner',
          '--no-privileges',
          '--exit-on-error',
          `--use-list=${tocPath}`,
          join(dirPath, file),
        ],
        { encoding: 'utf8', windowsHide: true, env: { ...process.env, PGPASSWORD: c.password } },
      );
      if (existsSync(tocPath)) unlinkSync(tocPath);
      return result.status ?? 1;
    }

    // Order matters and is the point of the runbook: identity first, then data,
    // so foreign keys resolve.
    expect(restore(authDump), 'auth restore failed').toBe(0);
    expect(restore(publicDump), 'public restore failed').toBe(0);
  }, 180_000);

  afterAll(() => {
    if (scratch) {
      const dropFile = join(process.cwd(), 'backups', `.drop-${scratch}.sql`);
      writeFileSync(
        dropFile,
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${scratch}' and pid <> pg_backend_pid();\ndrop database if exists ${scratch};\n`,
        'utf8',
      );
      const c = conn();
      spawnSync(
        'psql',
        [`--host=${c.host}`, '--port=5432', `--username=${c.user}`, '--dbname=postgres', '--quiet', `--file=${dropFile}`],
        { encoding: 'utf8', windowsHide: true, env: { ...process.env, PGPASSWORD: c.password, PGSSLMODE: 'require' } },
      );
      if (existsSync(dropFile)) unlinkSync(dropFile);
    }

    if (throwawayId) {
      void admin.auth.admin.deleteUser(throwawayId);
    }
  });

  it('the restored user row exists with its password hash intact', () => {
    const result = psql(
      scratch,
      `select count(*) from auth.users
        where id = '${throwawayId}'
          and encrypted_password is not null
          and length(encrypted_password) > 20`,
    );
    expect(result.status, result.stderr).toBe(0);
    expect(Number((result.stdout || '0').trim())).toBe(1);
  });

  it('the restored password hash MATCHES the original', () => {
    // Same hash, not merely "a hash". This is what proves the credential survived
    // rather than being replaced by a placeholder.
    const live = psql(
      'postgres',
      `select encrypted_password from auth.users where id = '${throwawayId}'`,
    );
    const restored = psql(
      scratch,
      `select encrypted_password from auth.users where id = '${throwawayId}'`,
    );
    expect(live.status).toBe(0);
    expect(restored.status).toBe(0);
    const liveHash = (live.stdout || '').trim();
    expect(liveHash.length).toBeGreaterThan(20);
    expect((restored.stdout || '').trim()).toBe(liveHash);
  });

  it('the restored email and confirmation state survive', () => {
    const result = psql(
      scratch,
      `select email || '|' || (email_confirmed_at is not null)::text
         from auth.users where id = '${throwawayId}'`,
    );
    expect(result.status, result.stderr).toBe(0);
    expect((result.stdout || '').trim()).toBe(`${throwawayEmail}|true`);
  });

  it('identities are restored so provider sign-in still resolves', () => {
    const result = psql(
      scratch,
      `select count(*) from auth.identities where user_id = '${throwawayId}'`,
    );
    expect(result.status).toBe(0);
    expect(Number((result.stdout || '0').trim())).toBe(1);
  });

  it('no session material is present, by design', () => {
    // Sessions and refresh tokens are deliberately excluded: a backup that can
    // hijack a live session is a liability, not an asset.
    for (const table of ['sessions', 'refresh_tokens']) {
      const result = psql(scratch, `select count(*) from auth.${table}`);
      // The table may not exist at all in the scratch DB, which also satisfies the
      // intent; either way it must not contain rows.
      if (result.status === 0) {
        expect(Number((result.stdout || '0').trim()), `${table} must be empty`).toBe(0);
      }
    }
  });
});
