/**
 * The business landing page data (FR-009a).
 *
 * ## Why this is a separate loader from `loadMenuForServicePoint`
 *
 * The QR loader starts from a physical token and resolves one table. This one starts from
 * a business and has no table at all - that is the whole difference, and it is why the
 * guest has to be asked which table they are at.
 *
 * ## What it deliberately shares
 *
 * The menu, the branding, the cover photos and the service fee all come from the same
 * queries and the same reader functions the QR page uses. A guest arriving from Instagram
 * and a guest scanning a sticker must see the same prices, the same photographs and the
 * same fee. Two loaders, one source of truth for the values.
 */

import { getServiceClient } from './supabase';
import { loadMenu, type CustomerMenuCategory } from './customer-menu';

/** A table a guest can choose from the landing page. */
export interface SelectableTable {
  readonly id: string;
  /** What the guest sees and what is printed on the table: "Table 4", "Room 12". */
  readonly label: string;
  readonly kind: string;
  /** Which venue it belongs to, so a multi-venue business is unambiguous. */
  readonly venueName: string;
  /** The QR token, so choosing a table is a link to the real menu, not a special path. */
  readonly qrToken: string;
  /** True when another party already has an open bill here. */
  readonly hasOpenBill: boolean;
}

export interface LandingPage {
  readonly businessName: string;
  readonly businessSlug: string;
  /** Null when the business is suspended or pending - the page then explains, not guesses. */
  readonly available: boolean;
  readonly unavailableReason: string | null;
  readonly tagline: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly heroImages: readonly string[];
  readonly categories: readonly CustomerMenuCategory[];
  readonly showFeatured: boolean;
  readonly serviceFeeKobo: number;
  /**
   * Tables a guest may choose. Empty means ordering is not open anywhere, and the page
   * must say so rather than render an empty dropdown.
   */
  readonly tables: readonly SelectableTable[];
}

interface BusinessRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  published_branding: Record<string, unknown> | null;
  branding: Record<string, unknown> | null;
  service_fee_kobo: number;
  cover_image_url: string | null;
  cover_image_urls: string[] | null;
}

interface PointRow {
  id: string;
  label: string;
  kind: string;
  qr_token: string | null;
  venue_id: string;
  venues: { id: string; name: string; is_active: boolean } | null;
}

/**
 * Build the landing page for a business, or null when the slug is not a real business.
 *
 * A suspended business returns a page with `available: false` rather than null: a guest
 * who followed a link deserves "this business is not taking orders", not a 404 that looks
 * like the link is broken.
 */
export async function loadLandingPage(slug: string): Promise<LandingPage | null> {
  const supabase = getServiceClient();

  const { data: business } = await supabase
    .from('businesses')
    .select(
      'id, slug, name, status, published_branding, branding, service_fee_kobo, cover_image_url, cover_image_urls',
    )
    .eq('slug', slug)
    .maybeSingle<BusinessRow>();

  if (!business) return null;

  const branding = business.published_branding ?? business.branding ?? {};
  const readColour = (key: string, fallback: string): string => {
    const value = branding[key];
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
  };
  const readFlag = (key: string): boolean => branding[key] !== false;

  const heroImages = [business.cover_image_url, ...(business.cover_image_urls ?? [])]
    .filter((url): url is string => typeof url === 'string')
    .filter((url) => /^https:\/\//.test(url) || url.startsWith('/'))
    .filter((url, index, all) => all.indexOf(url) === index);

  const base = {
    businessName: business.name,
    businessSlug: business.slug,
    tagline: typeof branding['tagline'] === 'string' ? branding['tagline'] : '',
    primaryColor: readColour('primaryColor', '#0f172a'),
    secondaryColor: readColour('secondaryColor', '#334155'),
    heroImages,
    showFeatured: readFlag('showFeatured'),
    serviceFeeKobo: business.service_fee_kobo,
  };

  /*
   * A business that is not active shows an explanation and no menu. Rendering the menu
   * anyway would invite a guest to pick a dish they cannot order.
   */
  if (business.status !== 'active') {
    return {
      ...base,
      available: false,
      unavailableReason:
        business.status === 'suspended'
          ? 'This business is not taking orders right now.'
          : 'This business is not open yet.',
      categories: [],
      tables: [],
    };
  }

  /*
   * Only tables that can actually take an order: an active point in an active venue, with
   * a QR token (a point without one has no session to hand off to). A closed table is not
   * listed, because offering it produces a form that always fails.
   */
  const { data: pointRows } = await supabase
    .from('service_points')
    .select('id, label, kind, qr_token, venue_id, venues ( id, name, is_active )')
    .eq('business_id', business.id)
    .eq('status', 'active')
    .order('label')
    .returns<PointRow[]>();

  const usable = (pointRows ?? []).filter(
    (row) => row.qr_token !== null && row.qr_token !== '' && row.venues?.is_active !== false,
  );

  /*
   * Which tables already have an open bill. One query rather than one per table: a
   * business has tens of tables, not thousands, and this is a landing page.
   */
  const pointIds = usable.map((row) => row.id);
  const openBillPoints = new Set<string>();

  if (pointIds.length > 0) {
    const { data: sessions } = await supabase
      .from('order_sessions')
      .select('service_point_id')
      .in('service_point_id', pointIds)
      .eq('status', 'open');

    for (const session of sessions ?? []) {
      if (typeof session.service_point_id === 'string') {
        openBillPoints.add(session.service_point_id);
      }
    }
  }

  const tables: SelectableTable[] = usable.map((row) => ({
    id: row.id,
    label: row.label,
    kind: row.kind,
    venueName: row.venues?.name ?? '',
    qrToken: row.qr_token!,
    hasOpenBill: openBillPoints.has(row.id),
  }));

  /*
   * The menu is the business's, shown at the first table's venue so a per-venue price
   * override is applied. With no tables at all there is no venue to resolve against, and
   * the menu is shown at business level.
   */
  const firstVenueId = usable[0]?.venue_id ?? null;
  const categories = await loadMenu(business.id, firstVenueId);

  return {
    ...base,
    available: true,
    unavailableReason: null,
    categories,
    tables,
  };
}
