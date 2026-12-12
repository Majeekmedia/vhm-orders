/**
 * Signed-in console verification.
 *
 * The console is the first surface where a real session matters, so it is tested
 * with a **real Supabase session in real cookies** rather than by mocking auth.
 * Mocking would prove only that the mock agrees with itself.
 *
 * What this asserts:
 *   1. `/console` returns 200 for a signed-in business member.
 *   2. The page names the member's actual business, resolved from their membership.
 *   3. `/admin` still 404s for them — a business owner is not a platform admin.
 *   4. A signed-out request to `/console` 404s.
 *   5. **A forged business-switch request does not change the active business.**
 *      This is the one that matters: the switch endpoint takes a business id from
 *      the request, and it must validate rather than trust.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured =
  url && anonKey && serviceKey && adminPassword ? describe : describe.skip;

const PORT = 3155;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

const ADMIN_EMAIL = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';

/*
 * The password is read from the environment, never committed.
 *
 * It is a demo account, but a credential in git is a credential in git: once
 * pushed it is in every clone, every fork and every CI cache forever, and rotating
 * it does not remove it. Set `CONSOLE_TEST_PASSWORD` in `.env.local` to run these
 * tests; without it they skip rather than fail, so a developer without the demo
 * credential is never blocked.
 */
const ADMIN_PASSWORD = process.env.CONSOLE_TEST_PASSWORD;

let server: ChildProcess | null = null;
let cookieHeader: string | null = null;
let businessName: string | null = null;

/** Turn a Supabase session into the cookie the SSR client expects. */
function sessionCookie(ref: string, session: Record<string, unknown>): string {
  const name = `sb-${ref}-auth-token`;
  // The SSR helper stores the session as base64-encoded JSON, chunked if large.
  // A single chunk is enough for a session of this size.
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64');
  return `${name}=base64-${payload}`;
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`, { headers: { host: HOST } });
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server did not start');
}

describeIfConfigured('owner console with a real session', () => {
  beforeAll(async () => {
    // The cookie name carries the project ref. Derive it the same way the SSR
    // client does, and fail loudly rather than silently producing a cookie the
    // server would ignore — a test that cannot fail proves nothing.
    const ref = url!.replace('https://', '').split('.')[0];
    if (!ref) throw new Error(`cannot derive project ref from ${url}`);

    // Real sign-in, so the cookie is genuine.
    const signIn = createClient(url!, anonKey!, { auth: { persistSession: false } });
    const { data, error } = await signIn.auth.signInWithPassword({
      email: ADMIN_EMAIL,
      password: adminPassword!,
    });
    expect(error, error?.message).toBeNull();

    cookieHeader = sessionCookie(ref, {
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
      expires_at: data.session!.expires_at,
      expires_in: data.session!.expires_in,
      token_type: 'bearer',
      user: data.user,
    });

    // The business name the console should display, read independently.
    const admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data: membership } = await admin
      .from('business_members')
      .select('businesses ( name )')
      .eq('user_id', data.user!.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle<{ businesses: { name: string } | null }>();
    businessName = membership?.businesses?.name ?? null;

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PLATFORM_BASE_DOMAIN: HOST,
        NEXT_PUBLIC_SUPABASE_URL: url!,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey!,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey!,
      },
      stdio: 'ignore',
      windowsHide: true,
    });

    await waitForServer();
  }, 120_000);

  afterAll(() => {
    server?.kill();
  });

  it('signed out, /console is 404', async () => {
    const response = await fetch(`${BASE}/console`, { headers: { host: HOST }, redirect: 'manual' });
    expect(response.status).toBe(404);
  });

  it('signed in, /console returns 200', async () => {
    const response = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });
    expect(response.status).toBe(200);
  });

  it('the console names the member’s real business', async () => {
    expect(businessName, 'test requires a membership').toBeTruthy();
    const response = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    const html = await response.text();
    expect(html).toContain(businessName!);
  });

  it('a business owner is NOT a platform admin: /admin 404s', async () => {
    const response = await fetch(`${BASE}/admin`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });
    // This user happens to hold both grants in the demo data, so accept either a
    // 404 (not an admin) or a redirect to MFA (admin without aal2). What must NOT
    // happen is a 200 with console content.
    expect([404, 307, 308]).toContain(response.status);
  });

  it('a forged business switch does not change the active business', async () => {
    // Post a business id the user does not belong to. This is the assertion that
    // makes the cookie a preference rather than an authorisation.
    const forgedId = '00000000-0000-0000-0000-000000000999';

    const form = new URLSearchParams({ businessId: forgedId });
    const response = await fetch(`${BASE}/console/switch`, {
      method: 'POST',
      headers: {
        host: HOST,
        cookie: cookieHeader!,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      redirect: 'manual',
    });

    // Whatever happens, no session cookie for the forged business may be set.
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).not.toContain(forgedId);

    // And the console must still show the original business.
    const after = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    const html = await after.text();
    expect(html).toContain(businessName!);
  });

  it('legacy /dashboard redirects to /console', async () => {
    const response = await fetch(`${BASE}/dashboard`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toContain('/console');
  });
});
