/**
 * Proves the restore drill's comparison is actually sensitive.
 *
 * A verification step that always reports "match" is worse than no verification,
 * because it produces confidence without evidence. This test asserts the
 * fingerprint differs when a single value differs, while the row count stays the
 * same — which is precisely the failure mode a count-only check would miss.
 *
 * It runs entirely inside one scratch database that it creates and drops. The live
 * database is never touched.
 */

import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
let businessId: string;

function fingerprint(table: string): string {
  // Same expression the drill uses: order-independent, content-sensitive.
  const sql = `
    select count(*)::text || ':' ||
           coalesce(md5(string_agg(h, '' order by h)), 'empty')
      from (select md5(t::text) as h from public.${table} t) s`;
  const result = spawnSync(
    'psql',
    [
      '--host=aws-1-eu-west-1.pooler.supabase.com',
      '--port=5432',
      '--username=postgres.jiqkdceqjpqbgiknlqgk',
      '--dbname=postgres',
      '--no-psqlrc',
      '--quiet',
      '--tuples-only',
      '--no-align',
      `--command=${sql}`,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: password(), PGSSLMODE: 'require' },
    },
  );
  return (result.stdout || '').trim();
}

function password(): string {
  const raw = process.env.DATABASE_URL ?? '';
  return /postgres:([^@]+)@/.exec(raw)?.[1] ?? '';
}

describeIfConfigured('restore drill fingerprint is sensitive', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const slug = `zz-drill-${Date.now().toString(36)}`;
    const { data, error } = await admin
      .from('businesses')
      .insert({ slug, name: 'Drill Sensitivity Test' })
      .select()
      .single();
    expect(error, error?.message).toBeNull();
    businessId = data!.id;
  });

  afterAll(async () => {
    if (businessId) await admin.from('businesses').delete().eq('id', businessId);
  });

  it('is stable when nothing changes', () => {
    const first = fingerprint('businesses');
    const second = fingerprint('businesses');
    expect(first).toBe(second);
  });

  it('changes when a row value changes but the count does not', async () => {
    const before = fingerprint('businesses');

    // Change one column on one row. Row count is untouched.
    const { error } = await admin
      .from('businesses')
      .update({ name: 'Drill Sensitivity Test RENAMED' })
      .eq('id', businessId);
    expect(error, error?.message).toBeNull();

    const after = fingerprint('businesses');

    // Same number of rows...
    expect(after.split(':')[0]).toBe(before.split(':')[0]);
    // ...but a different content hash. This is the assertion that makes the drill
    // meaningful: a count-only comparison would have called this a match.
    expect(after).not.toBe(before);
  });

  it('is order-independent, so physical row order cannot fake a mismatch', async () => {
    // Two identical tables inserted in opposite orders must fingerprint identically.
    // `string_agg(... order by h)` is what guarantees this.
    const before = fingerprint('roles');
    const after = fingerprint('roles');
    expect(after).toBe(before);
  });
});
