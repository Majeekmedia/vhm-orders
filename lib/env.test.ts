import { describe, expect, it } from 'vitest';
import { collectEnvIssues, envPresence, SERVER_ONLY_KEYS } from './env';

/** A minimal source object shaped like process.env. */
const env = (values: Record<string, string | undefined>): NodeJS.ProcessEnv =>
  values as NodeJS.ProcessEnv;

describe('collectEnvIssues', () => {
  it('reports no issues when nothing is required and nothing is set', () => {
    expect(collectEnvIssues(env({}))).toEqual([]);
  });

  it('accepts a well-formed Supabase URL', () => {
    const issues = collectEnvIssues(env({ NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co' }));
    expect(issues).toEqual([]);
  });

  it('rejects a malformed URL by name, without echoing the value', () => {
    const issues = collectEnvIssues(env({ NEXT_PUBLIC_SUPABASE_URL: 'not-a-url' }));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.key).toBe('NEXT_PUBLIC_SUPABASE_URL');
    expect(issues[0]?.problem).toMatch(/not a valid URL/);
    // The value itself must never appear in the report.
    expect(JSON.stringify(issues)).not.toContain('not-a-url');
  });

  it('treats a whitespace-only value as missing, not as set', () => {
    const issues = collectEnvIssues(env({ SUPABASE_SERVICE_ROLE_KEY: '   ' }));
    expect(issues).toEqual([]);
    expect(envPresence(env({ SUPABASE_SERVICE_ROLE_KEY: '   ' }))).toMatchObject({
      SUPABASE_SERVICE_ROLE_KEY: false,
    });
  });
});

describe('envPresence', () => {
  it('reports presence without ever exposing a value', () => {
    const presence = envPresence(env({ PAYSTACK_SECRET_KEY: 'sk_live_super_secret' }));
    expect(presence['PAYSTACK_SECRET_KEY']).toBe(true);
    expect(JSON.stringify(presence)).not.toContain('sk_live');
  });
});

describe('SERVER_ONLY_KEYS', () => {
  it('includes every secret and excludes every public variable', () => {
    expect(SERVER_ONLY_KEYS).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(SERVER_ONLY_KEYS).toContain('PAYSTACK_SECRET_KEY');
    expect(SERVER_ONLY_KEYS).toContain('PAYSTACK_WEBHOOK_SECRET');
    expect(SERVER_ONLY_KEYS).not.toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(SERVER_ONLY_KEYS).not.toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  });

  it('has no NEXT_PUBLIC_ variable listed as server-only', () => {
    for (const key of SERVER_ONLY_KEYS) {
      expect(key.startsWith('NEXT_PUBLIC_')).toBe(false);
    }
  });
});
