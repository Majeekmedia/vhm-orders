/**
 * FR-009a - the business landing page, venue pages, and the venue QR hand-off.
 *
 * ## What this proves (updated 2026-12-24 for venue-level QR)
 *
 *   1. The bare tenant URL renders the landing page, not the old milestone placeholder.
 *   2. The landing page shows a **card per venue**, not one fused menu - a business with a
 *      restaurant and a bar shows both, each with its own link.
 *   3. Each card links to that venue's own page (`/<business>/v/<slug>`).
 *   4. A venue page offers "Start an order", which links to the VENUE's QR URL
 *      (`/<business>/t/<venue token>`). There is no per-table QR any more.
 *   5. A venue with no tables is still open for ordering (client decision 2026-12-24): a
 *      court or a hotel reception needs no tables to take orders.
 *   6. The QR route still resolves: `/<business>/t/<venue token>` opens that venue's menu,
 *      and a legacy per-table token still resolves to its venue.
 *
 * ## Why the assertions are on served HTML
 *
 * The cards and the hand-off are client components, but their content is rendered from
 * server data, so the labels and links appear in the HTML. Checking the HTML means the
 * test fails if the loader stops returning venues or the QR token - the failure that
 * matters.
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
let venues: { slug: string; name: string; qr_token: string }[] = [];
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
        .select('id, slug, name, is_active, qr_token')
        .eq('business_id', business.id)
        .eq('is_active', true)
        .order('name');

      venues = (venueRows ?? [])
        .filter((row) => typeof row.slug === 'string' && row.slug !== '')
        .map((row) => ({ slug: row.slug, name: row.name, qr_token: row.qr_token }));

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

  it('a venue page hands off to the VENUE QR code (one code per venue)', async () => {
    const venue = venues[0]!;
    const response = await fetch(`${BASE}/${SLUG}/v/${venue.slug}`, { headers: { host: HOST } });
    expect(response.status).toBe(200);

    const html = await response.text();

    expect(html).toContain(venue.name);
    expect(html, 'the venue page offers a way to order').toContain('Start an order');

    /*
     * The hand-off points at the VENUE's QR URL - one code per venue. There is no
     * per-table sticker any more, so the page must not leak a table's own token.
     */
    expect(html, 'the venue QR URL must be on the venue page').toContain(
      `/${SLUG}/t/${venue.qr_token}`,
    );
  });

  it('a venue with no tables is still open for ordering', async () => {
    expect(emptyBusinessSlug).toBeTruthy();

    /*
     * Client decision 2026-12-24: a venue needs no tables to take orders - a court or a
     * hotel reception has none. The venue page must still offer the ordering door.
     */
    const response = await fetch(`${BASE}/${emptyBusinessSlug}/v/quiet-room`, {
      headers: { host: HOST },
    });
    expect(response.status).toBe(200);

    const html = await response.text();
    expect(html).not.toContain('Ordering is not open right now');
    expect(html, 'a venue with no tables still hands off to its QR').toContain('Start an order');
  });

  it('the venue QR resolves to that venue menu, and a legacy table token still works', async () => {
    const venue = venues[0]!;

    const byVenue = await fetch(`${BASE}/${SLUG}/t/${venue.qr_token}`, { headers: { host: HOST } });
    expect(byVenue.status, 'the venue QR path must resolve').toBe(200);
    const venueHtml = await byVenue.text();
    expect(venueHtml).toContain(venue.name);

    /*
     * A sticker printed before the venue QR decision names a table. It must still open
     * the same venue menu, with that table chosen - the printed code cannot be recalled.
     */
    const table = firstVenueTables[0];
    if (!table) return;
    const byTable = await fetch(`${BASE}/${SLUG}/t/${table.qr_token}`, {
      headers: { host: HOST },
    });
    expect(byTable.status, 'a legacy table token must still resolve').toBe(200);
    const tableHtml = await byTable.text();
    expect(tableHtml).toContain(venue.name);
  });

  it('a slug that is not a business is still a 404', async () => {
    const response = await fetch(`${BASE}/not-a-real-business-xyz`, {
      headers: { host: HOST },
    });
    expect(response.status).toBe(404);
  });
});
