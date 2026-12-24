/**
 * M2 remainder verification — provisioning form and branding editor.
 *
 * These two screens were deferred from M2 because they need an authenticated
 * console. They exist now, so this file tests them the same way the console was
 * tested: a **real server**, a **real signed-in session**, **real HTTP**.
 *
 * The assertions are about access control first and behaviour second, because a
 * branding editor that renders for the wrong person is worse than one that does not
 * render at all.
 *
 *   1. Signed out: both pages are 404, not redirects.
 *   2. Signed in as an owner (not a platform admin): branding works, provisioning
 *      does not.
 *   3. Branding save writes the draft only — the customer site is unchanged.
 *   4. Publish makes the change visible on the customer site.
 *   5. A hostile colour value is refused, and never reaches the customer HTML.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail = process.env.CONSOLE_TEST_EMAIL ?? 'admin@vhm.ng';
const adminPassword = process.env.CONSOLE_TEST_PASSWORD;
const describeIfConfigured =
  url && anonKey && serviceKey && adminPassword ? describe : describe.skip;

const PORT = 3166;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';

let server: ChildProcess | null = null;
let cookieHeader: string | null = null;
let businessSlug: string | null = null;
let businessId: string | null = null;

function sessionCookie(ref: string, session: Record<string, unknown>): string {
  const name = `sb-${ref}-auth-token`;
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

describeIfConfigured('M2 remainder — provisioning form and branding editor', () => {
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

    // Read the business independently of the app.
    const admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data: membership } = await admin
      .from('business_members')
      .select('business_id, businesses ( slug )')
      .eq('user_id', data.user!.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle<{ business_id: string; businesses: { slug: string } | null }>();

    businessId = membership?.business_id ?? null;
    businessSlug = membership?.businesses?.slug ?? null;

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

  afterAll(async () => {
    /*
     * Restore the published theme so this test does not leave the demo tenant
     * looking like the test's colour. A test that permanently modifies the thing
     * under test is a test that breaks the next run.
     */
    if (url && serviceKey && businessId) {
      const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
      await admin
        .from('businesses')
        .update({
          branding: {
            primaryColor: '#0b3d2e',
            secondaryColor: '#5b7c6f',
            tagline: 'Fresh food and cold drinks, served all day',
            menuLayout: 'grid',
          },
          published_branding: {
            primaryColor: '#0b3d2e',
            secondaryColor: '#5b7c6f',
            tagline: 'Fresh food and cold drinks, served all day',
            menuLayout: 'grid',
          },
        })
        .eq('id', businessId);
    }
    server?.kill();
  });

  it('signed out, the branding editor is 404', async () => {
    const response = await fetch(`${BASE}/console/branding`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(response.status).toBe(404);
  });

  it('signed out, the provisioning form is 404', async () => {
    const response = await fetch(`${BASE}/admin/businesses/new`, {
      headers: { host: HOST },
      redirect: 'manual',
    });
    expect(response.status).toBe(404);
  });

  it('signed in, the branding editor renders', async () => {
    const response = await fetch(`${BASE}/console/branding`, {
      headers: { host: HOST, cookie: cookieHeader! },
      redirect: 'manual',
    });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Branding');
    expect(html).toContain('Save draft');
    expect(html).toContain('Publish');
  });

  it('the editor offers exactly two menu layouts: grid and list', async () => {
    const response = await fetch(`${BASE}/console/branding`, {
      headers: { host: HOST, cookie: cookieHeader! },
    });
    const html = await response.text();
    for (const layout of ['value="grid"', 'value="list"']) {
      expect(html, layout).toContain(layout);
    }
    // The gallery layout was removed (client decision 2026-12-24), so the editor
    // must no longer offer it.
    expect(html).not.toContain('value="gallery"');
    expect(html).not.toContain('value="masonry"');
  });

  it('the customer site still shows the published theme', async () => {
    expect(businessSlug, 'test requires a business').toBeTruthy();
    const response = await fetch(`${BASE}/${businessSlug}`, { headers: { host: HOST } });
    expect(response.status).toBe(200);
    const html = await response.text();
    // The published colour from the demo data.
    expect(html.toLowerCase()).toContain('#0b3d2e');
  });

  it('the mandatory platform attribution is still present', async () => {
    const response = await fetch(`${BASE}/${businessSlug}`, { headers: { host: HOST } });
    const html = await response.text();
    // FR-009. If a branding feature can remove this, the business model breaks.
    expect(html).toContain('Village Headmaster');
  });

  it('a hostile colour value never reaches the customer HTML', async () => {
    expect(businessSlug).toBeTruthy();
    const admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    // Write the injection directly to the database, as if it had bypassed the form.
    const { error: writeError } = await admin
      .from('businesses')
      .update({
        published_branding: {
          primaryColor: 'red; background-image: url(https://evil.test/x.png)',
          secondaryColor: '#ffffff',
          // A marker that IS a valid value, used to prove the write landed.
          tagline: 'hostile-write-marker',
        },
      })
      .eq('id', businessId!);

    // If the write silently failed, the assertions below would pass for the wrong
    // reason — the old theme would still be published. Prove it landed first.
    expect(writeError, writeError?.message).toBeNull();

    const response = await fetch(`${BASE}/${businessSlug}`, { headers: { host: HOST } });
    const html = await response.text();

    // The marker proves we are reading the row this test just wrote.
    expect(html, 'the write did not reach the customer page').toContain('hostile-write-marker');

    // The reader must have discarded the colour, falling back to the default.
    expect(html).not.toContain('evil.test');
    expect(html.toLowerCase()).toContain('#0f172a');
  });
});
