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
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { VenueStationExplainer } from '../venue-station-explainer';
import { allows } from '@/lib/policy';
import { canOpenConsolePage } from '@/lib/console-links';
import { getServiceClient } from '@/lib/supabase';
import { readBranding, resolveMenuLayout, type MenuLayout } from '@/lib/branding';
import { venueQrUrl, type ServicePointKind, type VenueKind } from '@/lib/venues';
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
  /** Client decision 2026-12-24: one QR token per venue. */
  qr_token: string;
}

interface PointRow {
  id: string;
  venue_id: string;
  label: string;
  kind: ServicePointKind;
  status: string;
  capacity: number | null;
  sort_order: number;
}

export default async function VenuesPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'venue.manage')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: venueRows }, { data: pointRows }, { data: brandingRow }] = await Promise.all([
    supabase
      .from('venues')
      .select('id, name, kind, is_active, sort_order, slug, description, cover_image_url, theme_override, ask_table_on_scan, qr_token')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<VenueRow[]>(),
    supabase
      .from('service_points')
      .select('id, venue_id, label, kind, status, capacity, sort_order')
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
      sortOrder: row.sort_order,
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
    /** Client decision 2026-12-24: the venue's one QR code. */
    qrToken: row.qr_token,
    qrUrl: venueQrUrl(business.slug, row.qr_token),
    points: pointsByVenue.get(row.id) ?? [],
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/venues" />
        {canOpenConsolePage(context.actor, '/console/menu') && (
  <Link href="/console/menu" style={{ color: 'var(--color-accent)' }}>
    Menu
  </Link>
)}
        {canOpenConsolePage(context.actor, '/console/orders') && (
  <Link href="/console/orders" style={{ color: 'var(--color-accent)' }}>
    Orders
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Venues and QR codes</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Each table, room or court gets a QR code. Guests scan it to see the menu and
          order. A point must be <strong>open</strong> before it accepts orders.
        </p>
        <p style={{ margin: '0.625rem 0 0', fontSize: '0.875rem' }}>
          <Link
            href="/console/venues/print"
            style={{ color: 'var(--color-accent)', fontWeight: 600 }}
          >
            Print QR codes
          </Link>{' '}
          <span style={{ color: 'var(--color-text-subtle)' }}>
            — one sticker per table, ready to print.
          </span>
        </p>
      </header>

      <VenueStationExplainer emphasise="venue" />

      <VenueManager venues={venues} />

      <RelatedLinks current="/console/venues" />
    </main>
  );
}
