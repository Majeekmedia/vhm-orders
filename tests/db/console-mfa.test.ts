/**
 * Console two-factor gate and role-switch landing (client decision/request 2026-12-27).
 *
 * Two live checks against a built server and a THROWAWAY tenant:
 *
 *   1. **Two-factor is off by default** — a member with no factor opens /console and
 *      /console/orders normally (200), and /console/security renders the "turn on"
 *      state.
 *   2. **Once a verified factor exists, an aal1 session is redirected to the
 *      challenge** — /console and /console/orders redirect to /console/mfa/challenge,
 *      while the challenge page and /console/security stay reachable (no redirect
 *      loop).
 *
 * It also checks the role-switch landing fix: a member whose role has no console
 * permission gets an explanation at /console instead of a 404, and a member with
 * `order.read.venue` is redirected from /console to /console/orders (200), so switching
 * someone to a role that can work the board never locks them out.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && anonKey && serviceKey ? describe : describe.skip;

const PORT = 3225;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';
const stamp = Date.now().toString(36);

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let businessId = '';
const createdUserIds: string[] = [];

function sessionCookie(ref: string, session: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64');
  return `sb-${ref}-auth-token=base64-${payload}`;
}

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of input.replace(/=+$/, '').toUpperCase()) {
    const value = alphabet.indexOf(ch);
    if (value !== -1) bits += value.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP (SHA-1, 30s period) so the test can enrol a real factor. */
function totp(secret: string): string {
  const counter = Math.floor(Date.now() / 30_000);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/**
 * Verify a code, retrying once across a TOTP window boundary.
 *
 * A code generated at :29 can expire before the request lands at :30, which would
 * fail the suite for a reason that has nothing to do with the gate. Two attempts
 * two seconds apart covers a boundary without hiding a real failure.
 */
async function verifyAcrossBoundary(
  verify: (code: string) => Promise<{ error: { message: string } | null }>,
  secret: string,
) {
  let lastError = await verify(totp(secret));
  if (lastError.error) {
    const secondsIntoWindow = Math.floor((Date.now() % 30_000) / 1000);
    // Wait for the next window so the second code is definitely different.
    await new Promise((resolve) => setTimeout(resolve, (31 - secondsIntoWindow) * 1000));
    lastError = await verify(totp(secret));
  }
  return lastError;
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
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

/** A fresh signed-in member of the throwaway business, returning a cookie header. */
async function makeMember(
  label: string,
  permissions: readonly string[],
): Promise<{ cookie: string; userId: string; email: string; password: string }> {
  const email = `zz-consolemfa-${label}-${stamp}@example.com`;
  const password = `Mfa-${stamp}-${label}-Aa1!`;

  const { data: userData, error: userError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  expect(userError, userError?.message).toBeNull();
  const userId = userData!.user!.id;
  createdUserIds.push(userId);

  const { data: role, error: roleError } = await admin
    .from('roles')
    .insert({ business_id: businessId, name: `Role ${label} ${stamp}`, is_preset: false })
    .select('id')
    .single<{ id: string }>();
  expect(roleError, roleError?.message).toBeNull();

  if (permissions.length > 0) {
    const { error: permError } = await admin
      .from('role_permissions')
      .insert(permissions.map((permission) => ({ role_id: role!.id, permission })));
    expect(permError, permError?.message).toBeNull();
  }

  const { error: memberError } = await admin.from('business_members').insert({
    business_id: businessId,
    user_id: userId,
    role_id: role!.id,
    display_name: label,
    status: 'active',
    is_owner: false,
  });
  expect(memberError, memberError?.message).toBeNull();

  const ref = url!.replace('https://', '').split('.')[0] ?? '';
  const signIn = createClient(url!, anonKey!, { auth: { persistSession: false } });
  const { data: session, error: signInError } = await signIn.auth.signInWithPassword({
    email,
    password,
  });
  expect(signInError, signInError?.message).toBeNull();

  return {
    cookie: sessionCookie(ref, {
      access_token: session!.session!.access_token,
      refresh_token: session!.session!.refresh_token,
      expires_at: session!.session!.expires_at,
      expires_in: session!.session!.expires_in,
      token_type: 'bearer',
      user: session!.session!.user,
    }),
    userId,
    email,
    password,
  };
}

describeIfConfigured('console two-factor gate and role-switch landing', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business, error } = await admin
      .from('businesses')
      .insert({
        slug: `zz-consolemfa-${stamp}`.slice(0, 40),
        name: `Console MFA Test ${stamp}`,
        status: 'active',
      })
      .select('id')
      .single<{ id: string }>();
    expect(error, error?.message).toBeNull();
    businessId = business!.id;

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
  }, 180_000);

  afterAll(async () => {
    // Deleting the throwaway business cascades its roles, memberships and any MFA
    // factors are removed with the auth users below.
    if (businessId) await admin.from('businesses').delete().eq('id', businessId);
    for (const id of createdUserIds) await admin.auth.admin.deleteUser(id);
    server?.kill();
  });

  it('two-factor is OFF by default: a member with no factor opens the console normally', async () => {
    const member = await makeMember('default', ['order.read.venue', 'menu.read', 'task.complete']);

    const consoleRes = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: member.cookie },
      redirect: 'manual',
    });
    // No factor: /console does not redirect to the challenge (a worker gets sent to the
    // board, which is redirect behaviour we assert separately below).
    expect(consoleRes.headers.get('location') ?? '').not.toContain('/console/mfa/challenge');

    const board = await fetch(`${BASE}/console/orders`, {
      headers: { host: HOST, cookie: member.cookie },
    });
    expect(board.status).toBe(200);

    const security = await fetch(`${BASE}/console/security`, {
      headers: { host: HOST, cookie: member.cookie },
    });
    expect(security.status).toBe(200);
    const html = await security.text();
    expect(html).toContain('Turn on two-factor');
  });

  it(
    'with a verified factor, an aal1 session is sent to the challenge (and cannot loop)',
    async () => {
    const member = await makeMember('factor', ['order.read.venue', 'menu.read', 'task.complete']);

    // Enrol a REAL verified factor for this member, exactly as the security page does.
    const client = createClient(url!, anonKey!, { auth: { persistSession: false } });
    await client.auth.signInWithPassword({ email: member.email, password: member.password });
    const { data: enrolled, error: enrolError } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Probe',
    });
    expect(enrolError, enrolError?.message).toBeNull();
    const { data: challenge } = await client.auth.mfa.challenge({ factorId: enrolled!.id });
    const verifyError = await verifyAcrossBoundary(
      (code) =>
        client.auth.mfa.verify({
          factorId: enrolled!.id,
          challengeId: challenge!.id,
          code,
        }),
      enrolled!.totp.secret,
    );
    expect(verifyError.error, verifyError.error?.message).toBeNull();

    // A FRESH password-only sign-in is aal1 with a verified factor -> gate applies.
    const fresh = createClient(url!, anonKey!, { auth: { persistSession: false } });
    const { data: session } = await fresh.auth.signInWithPassword({
      email: member.email,
      password: member.password,
    });
    const ref = url!.replace('https://', '').split('.')[0] ?? '';
    const aal1Cookie = sessionCookie(ref, {
      access_token: session!.session!.access_token,
      refresh_token: session!.session!.refresh_token,
      expires_at: session!.session!.expires_at,
      expires_in: session!.session!.expires_in,
      token_type: 'bearer',
      user: session!.session!.user,
    });

    for (const path of ['/console', '/console/orders', '/console/tasks']) {
      const res = await fetch(`${BASE}${path}`, {
        headers: { host: HOST, cookie: aal1Cookie },
        redirect: 'manual',
      });
      expect(res.status, `${path} should redirect while MFA is pending`).toBe(307);
      expect(res.headers.get('location') ?? '', path).toContain('/console/mfa/challenge');
    }

    // The challenge page and the security page stay reachable (no redirect loop).
    const challengePage = await fetch(`${BASE}/console/mfa/challenge`, {
      headers: { host: HOST, cookie: aal1Cookie },
      redirect: 'manual',
    });
    expect(challengePage.status).toBe(200);

    const securityPage = await fetch(`${BASE}/console/security`, {
      headers: { host: HOST, cookie: aal1Cookie },
      redirect: 'manual',
    });
    expect(securityPage.status).toBe(200);

    // Complete the challenge: the new session is aal2 and /console/orders opens again.
    const { data: nextChallenge } = await fresh.auth.mfa.challenge({ factorId: enrolled!.id });
    const stepUpError = await verifyAcrossBoundary(
      (code) =>
        fresh.auth.mfa.verify({
          factorId: enrolled!.id,
          challengeId: nextChallenge!.id,
          code,
        }),
      enrolled!.totp.secret,
    );
    expect(stepUpError.error, stepUpError.error?.message).toBeNull();

    const { data: session2 } = await fresh.auth.getSession();
    const aal2Cookie = sessionCookie(ref, session2.session as unknown as Record<string, unknown>);

    const afterStepUp = await fetch(`${BASE}/console/orders`, {
      headers: { host: HOST, cookie: aal2Cookie },
    });
    expect(afterStepUp.status).toBe(200);
  }, 120_000);

  it('a role with no console permission lands on an explanation, not a 404', async () => {
    // Exactly the shape a freshly-made role can have: a couple of permissions that
    // open no console page (no order.read.*, no mobile dashboard permission).
    const member = await makeMember('bare', ['menu.read', 'order.prepare']);

    const res = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: member.cookie },
      redirect: 'manual',
    });
    expect(res.status, 'a member with no openable page must not get a 404').toBe(200);
    const html = await res.text();
    expect(html).toContain('no console pages');
  });

  it('a member switched to a board role is redirected to the board, not a 404', async () => {
    const member = await makeMember('board', ['order.read.venue', 'order.accept', 'task.complete']);

    const consoleRes = await fetch(`${BASE}/console`, {
      headers: { host: HOST, cookie: member.cookie },
      redirect: 'manual',
    });
    expect(consoleRes.status).toBe(307);
    expect(consoleRes.headers.get('location') ?? '').toContain('/console/orders');

    const boardRes = await fetch(`${BASE}/console/orders`, {
      headers: { host: HOST, cookie: member.cookie },
    });
    expect(boardRes.status).toBe(200);
  });
});
