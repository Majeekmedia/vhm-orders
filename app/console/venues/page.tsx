/**
 * Venues page (FR-013, FR-015, FR-016).
 *
 * Guard: `venue.manage`. The QR links are derived here so the component receives ready
 * URLs — the base URL is server configuration, not something the browser should build.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { getServiceClient } from '@/lib/supabase';
import { readBranding, resolveMenuLayout, type MenuLayout } from '@/lib/branding';
import { servicePointUrl, type ServicePointKind, type VenueKind } from '@/lib/venues';
import { VenueManager, type ServicePointView, type VenueView } from './venue-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Venues — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface VenueRow {
  id: string;
  name: string;
  kind: VenueKind;
  is_active: boolean;
  sort_order: number;
  slug: string | null;
  description: string;
  cover_image_url: string | null;
  /** FR-008: optional per-venue theme override; may carry menuLayout. */
  theme_override: Record<string, unknown> | null;
  /** Client decision 2026-12-22: ask "which table?" on the venue page. */
  ask_table_on_scan: boolean;
}

interface PointRow {
  id: string;
  venue_id: string;
  label: string;
  kind: ServicePointKind;
  status: string;
  capacity: number | null;
  qr_token: string;
  sort_order: number;
}

export default async function VenuesPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'venue.manage')) notFound();

  const { business } = context;
  const supabase = getServiceClient();

  const [{ data: venueRows }, { data: pointRows }, { data: brandingRow }] = await Promise.all([
    supabase
      .from('venues')
      .select('id, name, kind, is_active, sort_order, slug, description, cover_image_url, theme_override, ask_table_on_scan')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<VenueRow[]>(),
    supabase
      .from('service_points')
      .select('id, venue_id, label, kind, status, capacity, qr_token, sort_order')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<PointRow[]>(),
    supabase
      .from('businesses')
      .select('published_branding, branding')
      .eq('id', business.id)
      .maybeSingle<{
        published_branding: Record<string, unknown> | null;
        branding: Record<string, unknown> | null;
      }>(),
  ]);

  const businessLayout =
    readBranding(brandingRow?.published_branding ?? brandingRow?.branding ?? {}).menuLayout;

  const pointsByVenue = new Map<string, ServicePointView[]>();
  for (const row of pointRows ?? []) {
    const list = pointsByVenue.get(row.venue_id) ?? [];
    list.push({
      id: row.id,
      label: row.label,
      kind: row.kind,
      status: row.status,
      capacity: row.capacity,
      qrToken: row.qr_token,
      // Built server-side: the base URL is configuration, and a QR printed today must
      // encode the canonical path form so it survives a future domain change.
      url: servicePointUrl(business.slug, row.qr_token),
    });
    pointsByVenue.set(row.venue_id, list);
  }

  const venues: VenueView[] = (venueRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    isActive: row.is_active,
    slug: row.slug,
    description: row.description,
    coverImageUrl: row.cover_image_url,
    /** FR-008: the venue's layout override, null when it follows the business. */
    layoutOverride: (row.theme_override?.['menuLayout'] as MenuLayout | undefined) ?? null,
    /** The layout customers actually see for this venue. */
    effectiveLayout: resolveMenuLayout(businessLayout, row.theme_override),
    askTableOnScan: row.ask_table_on_scan !== false,
    points: pointsByVenue.get(row.id) ?? [],
  }));

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '56rem',
        margin: '0 auto',
        color: '#0f172a',
      }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <Link href="/console" style={{ color: '#1d4ed8' }}>
          ← Back to console
        </Link>
        <Link href="/console/menu" style={{ color: '#1d4ed8' }}>
          Menu
        </Link>
        <Link href="/console/orders" style={{ color: '#1d4ed8' }}>
          Orders
        </Link>
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Venues and QR codes</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
          Each table, room or court gets a QR code. Guests scan it to see the menu and
          order. A point must be <strong>open</strong> before it accepts orders.
        </p>
        <p style={{ margin: '0.625rem 0 0', fontSize: '0.875rem' }}>
          <Link
            href="/console/venues/print"
            style={{ color: '#1d4ed8', fontWeight: 600 }}
          >
            Print QR codes
          </Link>{' '}
          <span style={{ color: '#64748b' }}>
            — one sticker per table, ready to print.
          </span>
        </p>
      </header>

      <VenueManager venues={venues} />
    </main>
  );
}
