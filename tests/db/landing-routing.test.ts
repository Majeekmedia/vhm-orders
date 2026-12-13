/**
 * Landing-page routing — the bug that made the console unreachable.
 *
 * ## What went wrong
 *
 * `app/login/page.tsx` redirected every signed-in visitor to `/admin`, hardcoded.
 * `/admin` requires MFA, so the only account that existed — platform admin *and*
 * Zema's owner — was sent to the enrolment screen and could never reach `/console`.
 *
 * `app/login/actions.ts` had the correct logic. The two copies disagreed, which is
 * exactly the failure mode of duplicated routing decisions.
 *
 * Every test here is a real HTTP request against a real server with a real session.
 * The bug was invisible to typecheck, build and the unit suite — only a request to
 * `/login` while signed in showed it.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const adminEmail = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured = url && anonKey && adminPassword ? describe : describe.skip;

const PORT = 3211;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

let server: ChildProcess | null = null;
let cookieHeader: string | null = null;

function sessionCookie(ref: string, session: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64');
  return `sb-${ref}-auth-token=base64-${payload}`;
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

describeIfConfigured('landing-page routing', () => {
  beforeAll(async () => {
    const ref = url!.replace('https://', '').split('.')[0];
    if (!ref) throw new Error(`cannot derive project ref from ${url}`);

    const signIn = createClient(url!, anonKey!, { auth: { persistSession: false } });
    const { data, error } = await signIn.auth.signInWithPassword({
      email: adminEmail,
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

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PLATFORM_BASE_DOMAIN: HOST,
        NEXT_PUBLIC_SUPABASE_URL: url!,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey!,
        SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      },
      stdio: 'ignore',
      windowsHide: true,
    });

    await waitForServer();
  }, 120_000);

  afterAll(() => {
    server?.kill();
  });

  it('signed out, /login shows the form', async () => {
    const response = await fetch(`${BASE}/login`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Sign in');
  });

  it('THE BUG: signed in, /login does NOT redirect to /admin', async () => {
    /*
     * This is the assertion that was missing. `admin@vhm.ng` owns Zema, so the correct
     * destination is `/console`. The old code sent it to `/admin`, which requires MFA
     * and dead-ends the account.
     */
    const response = await fetch(`${BASE}/login`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });

    expect([303, 307, 308]).toContain(response.status);

    const location = response.headers.get('location') ?? '';
    expect(location, 'a business owner must land on the owner console').toContain('/console');
    expect(location, 'must NOT be sent to the MFA-gated platform console').not.toContain('/admin');
    expect(location).not.toContain('/mfa');
  });

  it('signed in, /login?logout-style escape shows the form instead of redirecting', async () => {
    /*
     * `?signedOut=1` must show the form even with a live cookie. Without this a user
     * with a stuck session has no route back to signing in as someone else, which is
     * exactly the trap the MFA redirect created.
     */
    const response = await fetch(`${BASE}/login?signedOut=1`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Sign in');
  });

  it('the owner console is reachable with this session', async () => {
    // The end the redirect was preventing. If this 404s, the redirect bug is back in a
    // different form.
    const response = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });
    expect(response.status).toBe(200);
  });

  it('/logout redirects to the login page', async () => {
    const response = await fetch(`${BASE}/logout`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });
    expect([303, 307, 308]).toContain(response.status);
    expect(response.headers.get('location') ?? '').toContain('/login');
  });
});
