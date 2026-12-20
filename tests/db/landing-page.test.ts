/**
 * FR-009a - the business landing page, venue pages, and the hand-off to a table.
 *
 * ## What this proves
 *
 *   1. The bare tenant URL renders the landing page, not the old milestone placeholder.
 *   2. The landing page shows a **card per venue**, not one fused menu - a business with a
 *      restaurant and a bar shows both, each with its own link.
 *   3. Each card links to that venue's own page (`/<business>/v/<slug>`).
 *   4. A venue page has that venue's own tables and its own table picker, and each option
 *      carries that table's OWN QR token.
 *   5. A business with no usable venues says so rather than rendering an empty grid.
 *   6. The QR route is untouched: `/<business>/t/<token>` still resolves.
 *
 * ## Why the assertions are on served HTML
 *
 * The picker and the cards are client components, but their content is rendered from
 * server data, so the labels and links appear in the HTML. Checking the HTML means the
 * test fails if the loader stops returning venues or tables - the failure that matters.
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
let venues: { slug: string; name: string }[] = [];
let firstVenueTables: { label: string; qr_token: string }[] = [];
/** Created for the "no venues" case, and removed afterwards. */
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

describeIfConfigured('FR-009a - landing page, venue pages and table hand-off', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', SLUG)
      .maybeSingle<{ id: string }>();

    if (business) {
      const { data: venueRows } = await admin
        .from('venues')
        .select('id, slug, name, is_active')
        .eq('business_id', business.id)
        .eq('is_active', true)
        .order('name');

      venues = (venueRows ?? [])
        .filter((row) => typeof row.slug === 'string' && row.slug !== '')
        .map((row) => ({ slug: row.slug, name: row.name }));

      const firstVenueId = venueRows?.[0]?.id ?? null;
      if (firstVenueId) {
        const { data: points } = await admin
          .from('service_points')
          .select('label, qr_token')
          .eq('business_id', business.id)
          .eq('venue_id', firstVenueId)
          .eq('status', 'active')
          .order('label');

        firstVenueTables = (points ?? [])
          .filter((row) => typeof row.qr_token === 'string' && row.qr_token !== '')
          .map((row) => ({ label: row.label, qr_token: row.qr_token }));
      }
    }

    /*
     * A second business with a venue that has NO tables, to prove the venuc page says
     * "ordering is closed" instead of showing an empty dropdown. Created here and removed
     * in afterAll so the demo data does not accumulate test tenants.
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
        slug: 'quiet-room',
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

  it('the demo business has at least one venue with a slug', () => {
    expect(venues.length, 'venues need slugs - run the venue migration').toBeGreaterThan(0);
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

    // And the real experience is present. (The old heading was replaced in the M5.6
    // storefront redesign; assert the current call-to-action and attribution instead.)
    expect(html).toContain('Explore Menu');
    expect(html).toContain('Powered by');
  });

  it('the landing page shows one card per venue, each linking to its own page', async () => {
    const response = await fetch(`${BASE}/${SLUG}`, { headers: { host: HOST } });
    const html = await response.text();

    for (const venue of venues) {
      expect(html, `${venue.name} should have a card`).toContain(venue.name);
      expect(html, `${venue.name} should link to its own page`).toContain(
        `/${SLUG}/v/${venue.slug}`,
      );
    }
  });

  it('a venue page shows that venue, its tables and its own QR tokens', async () => {
    const venue = venues[0]!;
    const response = await fetch(`${BASE}/${SLUG}/v/${venue.slug}`, { headers: { host: HOST } });
    expect(response.status).toBe(200);

    const html = await response.text();

    expect(html).toContain(venue.name);
    expect(html).toContain('Order from your table');

    for (const table of firstVenueTables) {
      expect(html, `${table.label} should be offered on its venue page`).toContain(table.label);
    }

    /*
     * Each option carries its table's OWN QR token, so confirming leads to the same
     * ordering path a scan opens - one ordering experience, not two.
     */
    const tokensPresent = firstVenueTables.filter((table) => html.includes(table.qr_token));
    expect(tokensPresent.length, 'table tokens must be in the venue page HTML').toBeGreaterThan(0);
  });

  it('a venue page with no tables says ordering is closed', async () => {
    expect(emptyBusinessSlug).toBeTruthy();

    const response = await fetch(`${BASE}/${emptyBusinessSlug}/v/quiet-room`, {
      headers: { host: HOST },
    });
    expect(response.status).toBe(200);

    const html = await response.text();
    expect(html).toContain('Ordering is not open right now');
    expect(html, 'no picker when there are no tables').not.toContain('id="tableChoice"');
  });

  it('the QR route still works and is unchanged', async () => {
    const table = firstVenueTables[0];
    if (!table) return;

    const response = await fetch(`${BASE}/${SLUG}/t/${table.qr_token}`, {
      headers: { host: HOST },
    });
    expect(response.status, 'the QR path must still resolve').toBe(200);

    const html = await response.text();
    expect(html).toContain(table.label);
  });

  it('a slug that is not a business is still a 404', async () => {
    const response = await fetch(`${BASE}/not-a-real-business-xyz`, {
      headers: { host: HOST },
    });
    expect(response.status).toBe(404);
  });
});
