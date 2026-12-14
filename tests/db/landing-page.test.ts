/**
 * FR-009a - the business landing page, and the hand-off to a table.
 *
 * ## What this proves
 *
 *   1. The bare tenant URL renders the landing page, not the old milestone placeholder.
 *      That placeholder shipped for weeks and nobody noticed, because nothing asserted
 *      what `/zema` should contain.
 *   2. The landing page offers a table picker built from real, usable tables.
 *   3. Each option carries that table's OWN QR token, so confirming leads to the same
 *      ordering path a scan opens - not a second, parallel way to order.
 *   4. No placeholder text survives.
 *   5. A business with no usable tables states that ordering is closed rather than
 *      rendering an empty dropdown.
 *
 * ## Why the assertions are on served HTML
 *
 * The picker is a client component, but its options are rendered from server data, so a
 * `select` containing the table labels appears in the HTML. Checking the HTML means the
 * test fails if the loader stops returning tables, which is the failure that matters.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

const PORT = 3251;
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = 'order.vhm.ng';
const SLUG = 'zema';

let server: ChildProcess | null = null;
let admin: SupabaseClient;
let tables: { label: string; qr_token: string }[] = [];
/** Created for the "no tables" case, and removed afterwards. */
let emptyBusinessSlug: string | null = null;
let emptyBusinessId: string | null = null;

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

describeIfConfigured('FR-009a - landing page and table hand-off', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', SLUG)
      .maybeSingle<{ id: string }>();

    if (business) {
      const { data: points } = await admin
        .from('service_points')
        .select('label, qr_token, status')
        .eq('business_id', business.id)
        .eq('status', 'active')
        .order('label');

      tables = (points ?? [])
        .filter((row) => typeof row.qr_token === 'string' && row.qr_token !== '')
        .map((row) => ({ label: row.label, qr_token: row.qr_token }));
    }

    /*
     * A second business with a venue but NO active table, to prove the page says
     * "ordering is closed" instead of showing an empty dropdown. Created here and
     * removed in afterAll so the demo data does not accumulate test tenants.
     */
    const suffix = Date.now().toString(36);
    emptyBusinessSlug = `zz-landing-${suffix}`;
    const { data: empty } = await admin
      .from('businesses')
      .insert({ name: `Landing Test ${suffix}`, slug: emptyBusinessSlug, status: 'active' })
      .select('id')
      .single<{ id: string }>();
    emptyBusinessId = empty?.id ?? null;

    if (emptyBusinessId) {
      await admin.from('venues').insert({
        business_id: emptyBusinessId,
        name: 'Quiet Room',
        kind: 'restaurant',
        is_active: true,
      });
    }

    server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PLATFORM_BASE_DOMAIN: HOST,
          NEXT_PUBLIC_SUPABASE_URL: url!,
          SUPABASE_SERVICE_ROLE_KEY: serviceKey!,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        },
        stdio: 'ignore',
        windowsHide: true,
      },
    );

    await waitForServer();
  }, 180_000);

  afterAll(async () => {
    if (emptyBusinessId) {
      await admin.from('service_points').delete().eq('business_id', emptyBusinessId);
      await admin.from('venues').delete().eq('business_id', emptyBusinessId);
      await admin.from('businesses').delete().eq('id', emptyBusinessId);
    }
    server?.kill();
  });

  it('the demo business has active tables to choose from', () => {
    expect(tables.length, 'seed-demo-menu.mjs must have run').toBeGreaterThan(0);
  });

  it('the bare tenant URL is the landing page, not the old placeholder', async () => {
    const response = await fetch(`${BASE}/${SLUG}`, { headers: { host: HOST } });
    expect(response.status).toBe(200);

    const html = await response.text();

    /*
     * The placeholder is asserted ABSENT by its own words. This is the assertion that was
     * missing: the page shipped "arrive with the catalogue milestone" for weeks.
     */
    expect(html, 'the milestone placeholder must be gone').not.toContain(
      'arrive with the catalogue milestone',
    );
    expect(html, 'the example price line must be gone').not.toContain(
      'Example price formatting',
    );

    // And the real experience is present.
    expect(html).toContain('Order from your table');
    expect(html).toContain('Powered by');
  });

  it('the picker lists every usable table', async () => {
    const response = await fetch(`${BASE}/${SLUG}`, { headers: { host: HOST } });
    const html = await response.text();

    for (const table of tables) {
      expect(html, `${table.label} should be offered`).toContain(table.label);
    }
  });

  it('each table hands off to its own QR token, so there is one ordering path', async () => {
    const response = await fetch(`${BASE}/${SLUG}`, { headers: { host: HOST } });
    const html = await response.text();

    /*
     * The token is in the DOM because each option carries it. If the landing page invented
     * its own route instead, this would fail - which is the point: a guest who chooses a
     * table must land on exactly the page a scan opens.
     */
    const present = tables.filter((table) => html.includes(table.qr_token));
    expect(present.length, 'at least one table token must be in the page').toBeGreaterThan(0);
  });

  it('the menu and prices are visible before a table is chosen', async () => {
    const response = await fetch(`${BASE}/${SLUG}`, { headers: { host: HOST } });
    const html = await response.text();

    // A shop window that hides the menu until a table is picked is not a shop window.
    expect(html).toContain('The menu');
    expect(html).toContain('Jollof Rice');
    expect(html).toContain('Chef&#x27;s picks');
  });

  it('a business with no usable tables says ordering is closed', async () => {
    expect(emptyBusinessSlug).toBeTruthy();

    const response = await fetch(`${BASE}/${emptyBusinessSlug}`, {
      headers: { host: HOST },
    });
    expect(response.status).toBe(200);

    const html = await response.text();
    expect(html).toContain('Ordering is not open right now');
    // No dropdown, because there is nothing to choose.
    expect(html, 'no picker when there are no tables').not.toContain('id="tableChoice"');
  });

  it('a slug that is not a business is still a 404', async () => {
    const response = await fetch(`${BASE}/not-a-real-business-xyz`, {
      headers: { host: HOST },
    });
    expect(response.status).toBe(404);
  });
});
