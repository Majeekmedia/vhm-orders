/**
 * The business landing page data (FR-009a).
 *
 * ## What the landing page is, now that a business has several venues
 *
 * A business like Zema has a restaurant, a hotel and a basketball court - three products
 * under one owner. So the landing page is a **shop window for the business**, showing one
 * card per venue. Each card carries that venue's photograph, what it is, how many tables
 * it has open, and the dishes the owner marked as featured there.
 *
 * Choosing a venue leads to that venue's own page (`/<business>/v/<slug>`), which has its
 * full menu and its own table picker. The QR route (`/<business>/t/<token>`) is untouched
 * and still goes straight to one table's menu.
 *
 * ## Why the menu is loaded per venue
 *
 * `venue_items` can exclude a dish from a venue or override its price (FR-013), so the
 * same business menu can legitimately look different in the bar and in the restaurant.
 * `loadMenu(businessId, venueId)` already applies that; a card gets the venue's own view.
 *
 * ## What it deliberately shares
 *
 * The menu, branding, cover photos and service fee all come from the same queries and the
 * same reader functions the QR page uses. A guest arriving from Instagram and a guest
 * scanning a sticker see the same prices and the same photographs.
 */

import { getServiceClient } from './supabase';
import { loadMenu, type CustomerMenuCategory } from './customer-menu';
import { flattenCategoryItems } from './menu-tree';
import { readPublishedTheme } from './published-branding';
import { readBranding, resolveMenuLayout, type MenuLayout } from './branding';

/** A table a guest can choose from the landing page or a venue page. */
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

/** A featured dish on a venue card. */
export interface LandingFeaturedItem {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly priceKobo: number | null;
  readonly tags: readonly string[];
}

/** One venue, as a card on the landing page. */
export interface VenueCard {
  readonly id: string;
  /** URL segment: `/zema/v/<slug>`. */
  readonly slug: string;
  readonly name: string;
  readonly kind: string;
  readonly description: string;
  readonly coverImageUrl: string | null;
  /** How many tables/rooms/courts are open for ordering right now. */
  readonly openCount: number;
  /**
   * True when this venue accepts orders at all (client decision 2026-12-24: a venue
   * needs no table to take orders - the venue QR opens its menu).
   */
  readonly orderable: boolean;
  /** Dishes the owner starred for THIS venue's menu. */
  readonly featured: readonly LandingFeaturedItem[];
}

export interface LandingPage {
  readonly businessName: string;
  readonly businessSlug: string;
  /** Business logo URL, or null when the owner has not set one. */
  readonly logoUrl: string | null;
  /** False when the business is suspended or pending - the page then explains, not guesses. */
  readonly available: boolean;
  readonly unavailableReason: string | null;
  readonly tagline: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly heroImages: readonly string[];
  /** FR-007 content fields. Empty/null when the owner has not set them. */
  readonly aboutText: string;
  readonly openingHours: string;
  readonly contactPhone: string | null;
  readonly socialLinks: readonly string[];
  /**
   * One card per active venue, in the owner's order. Empty means the business has no
   * usable venues, and the page says so rather than rendering an empty grid.
   */
  readonly venues: readonly VenueCard[];
  readonly serviceFeeKobo: number;
}

/** The data a venue page needs, for one venue. */
export interface VenuePage {
  readonly businessName: string;
  readonly businessSlug: string;
  /** Business logo URL, or null when the owner has not set one. */
  readonly logoUrl: string | null;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly tagline: string;
  readonly heroImages: readonly string[];
  /** FR-007 content fields, from the business the venue belongs to. */
  readonly aboutText: string;
  readonly openingHours: string;
  readonly contactPhone: string | null;
  readonly socialLinks: readonly string[];
  /** FR-008: the business layout, or this venue's override when set. */
  readonly menuLayout: MenuLayout;
  readonly venue: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly kind: string;
    readonly description: string;
    readonly coverImageUrl: string | null;
  };
  /** False when the venue is closed for ordering. */
  readonly orderable: boolean;
  readonly closedReason: string | null;
  readonly tables: readonly SelectableTable[];
  readonly categories: readonly CustomerMenuCategory[];
  /** Client decision 2026-12-22: ask "which table?" on the venue page when the venue has tables. */
  readonly askTableOnScan: boolean;
  /**
   * The venue's own QR token (client decision 2026-12-24). The venue page hands ordering
   * off to the venue QR flow: `/<business>/t/<venueToken>`, which asks for a table when
   * this venue asks for one.
   */
  readonly qrToken: string;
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

interface VenueRow {
  id: string;
  slug: string;
  name: string;
  kind: string;
  description: string;
  cover_image_url: string | null;
  is_active: boolean;
  /** Only selected on the venue-page lookup; absent on the landing listing. */
  theme_override?: Record<string, unknown> | null;
  /** Client decision 2026-12-22: ask "which table?" on the venue page. */
  ask_table_on_scan?: boolean | null;
  /** Client decision 2026-12-24: one QR token per venue. */
  qr_token?: string | null;
}

interface PointRow {
  id: string;
  label: string;
  kind: string;
  qr_token: string | null;
  venue_id: string;
  venues: { id: string; name: string; is_active: boolean } | null;
}

/** Safe image URLs only: https, or a root-relative path. */
function isSafeImage(url: string): boolean {
  return /^https:\/\//.test(url) || (url.startsWith('/') && !url.startsWith('//'));
}

function safeHeroImages(cover: string | null, extras: string[] | null): string[] {
  return [cover, ...(extras ?? [])]
    .filter((url): url is string => typeof url === 'string')
    .filter(isSafeImage)
    .filter((url, index, all) => all.indexOf(url) === index);
}

interface SharedBranding {
  readonly businessName: string;
  readonly businessSlug: string;
  readonly tagline: string;
  /** Business logo URL (customer-facing). Null when the owner has not set one. */
  readonly logoUrl: string | null;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly heroImages: readonly string[];
  readonly available: boolean;
  readonly unavailableReason: string | null;
  /** FR-007 content fields, read through the one defensive reader. */
  readonly aboutText: string;
  readonly openingHours: string;
  readonly contactPhone: string | null;
  readonly socialLinks: readonly string[];
}

/** Read the business's published theme once, for either page. */
async function readBusiness(
  slug: string,
): Promise<{ shared: SharedBranding; business: BusinessRow } | null> {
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

  const active = business.status === 'active';
  const content = readPublishedTheme(branding);
  const rawLogo = typeof branding['logoUrl'] === 'string' ? branding['logoUrl'] : '';
  // Same rule as the hero images: https or a root-relative path only, never raw text.
  const logoUrl =
    rawLogo !== '' && (rawLogo.startsWith('https://') || (rawLogo.startsWith('/') && !rawLogo.startsWith('//')))
      ? rawLogo
      : null;

  return {
    business,
    shared: {
      businessName: business.name,
      businessSlug: business.slug,
      tagline: typeof branding['tagline'] === 'string' ? branding['tagline'] : '',
      logoUrl,
      primaryColor: readColour('primaryColor', '#0f172a'),
      secondaryColor: readColour('secondaryColor', '#334155'),
      heroImages: safeHeroImages(business.cover_image_url, business.cover_image_urls),
      available: active,
      unavailableReason: active
        ? null
        : business.status === 'suspended'
          ? 'This business is not taking orders right now.'
          : 'This business is not open yet.',
      aboutText: content.aboutText,
      openingHours: content.openingHours,
      contactPhone: content.contactPhone,
      socialLinks: content.socialLinks,
    },
  };
}

/**
 * Which service points already have an open bill.
 *
 * One query rather than one per table: a business has tens of tables, not thousands, and
 * both the landing page and the venue page need this.
 */
async function openBillPointIds(pointIds: readonly string[]): Promise<Set<string>> {
  const open = new Set<string>();
  if (pointIds.length === 0) return open;

  const supabase = getServiceClient();
  const { data } = await supabase
    .from('order_sessions')
    .select('service_point_id')
    .in('service_point_id', [...pointIds])
    .eq('status', 'open');

  for (const session of data ?? []) {
    if (typeof session.service_point_id === 'string') open.add(session.service_point_id);
  }
  return open;
}

/** Usable points: active, with a QR token, inside an active venue. */
function usablePoints(rows: readonly PointRow[], onlyVenueId?: string): PointRow[] {
  return rows.filter(
    (row) =>
      row.qr_token !== null &&
      row.qr_token !== '' &&
      row.venues?.is_active !== false &&
      (onlyVenueId === undefined || row.venue_id === onlyVenueId),
  );
}

function toTables(rows: readonly PointRow[], open: ReadonlySet<string>): SelectableTable[] {
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    kind: row.kind,
    venueName: row.venues?.name ?? '',
    qrToken: row.qr_token!,
    hasOpenBill: open.has(row.id),
  }));
}

/**
 * The business landing page: one card per active venue (FR-009a).
 *
 * A suspended or pending business returns `available: false` rather than null: a guest
 * who followed a link deserves "this business is not taking orders", not a 404 that looks
 * like the link is broken.
 */
export async function loadLandingPage(slug: string): Promise<LandingPage | null> {
  const read = await readBusiness(slug);
  if (!read) return null;

  const { shared, business } = read;

  if (!shared.available) {
    return {
      ...shared,
      venues: [],
      serviceFeeKobo: business.service_fee_kobo,
    };
  }

  const supabase = getServiceClient();

  const { data: venueRows } = await supabase
    .from('venues')
    .select('id, slug, name, kind, description, cover_image_url, is_active')
    .eq('business_id', business.id)
    .eq('is_active', true)
    .order('name')
    .returns<VenueRow[]>();

  const venues = (venueRows ?? []).filter(
    (row) => typeof row.slug === 'string' && row.slug !== '',
  );

  if (venues.length === 0) {
    return { ...shared, venues: [], serviceFeeKobo: business.service_fee_kobo };
  }

  const { data: pointRows } = await supabase
    .from('service_points')
    .select('id, label, kind, qr_token, venue_id, venues ( id, name, is_active )')
    .eq('business_id', business.id)
    .eq('status', 'active')
    .returns<PointRow[]>();

  const usable = usablePoints(pointRows ?? []);

  /*
   * One menu load per venue, because `venue_items` can exclude a dish or override its
   * price per venue (FR-013). A venue with no tables still shows its featured dishes -
   * it just cannot be ordered from yet.
   */
  const cards: VenueCard[] = [];

  for (const venue of venues) {
    const menu = await loadMenu(business.id, venue.id);
    const featured: LandingFeaturedItem[] = flattenCategoryItems(menu)
      .filter((item) => item.isFeatured)
      .slice(0, 4)
      .map((item) => ({
        id: item.id,
        name: item.name,
        imageUrl: item.imageUrl,
        priceKobo: item.priceKobo,
        tags: item.tags,
      }));

    cards.push({
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      kind: venue.kind,
      description: venue.description ?? '',
      coverImageUrl: venue.cover_image_url,
      openCount: usable.filter((row) => row.venue_id === venue.id).length,
      orderable: venue.is_active !== false,
      featured,
    });
  }

  return {
    ...shared,
    venues: cards,
    serviceFeeKobo: business.service_fee_kobo,
  };
}

/**
 * One venue's own page: its menu and its own table picker (FR-009a).
 *
 * Returns null when the business or the venue slug does not exist for that business - the
 * lookup is scoped by business in the same query, so another business's venue slug simply
 * does not resolve rather than leaking its existence.
 */
export async function loadVenuePage(
  businessSlug: string,
  venueSlug: string,
): Promise<VenuePage | null> {
  const read = await readBusiness(businessSlug);
  if (!read) return null;

  const { shared, business } = read;
  if (!shared.available) return null;

  const supabase = getServiceClient();

  const { data: venue } = await supabase
    .from('venues')
    .select('id, slug, name, kind, description, cover_image_url, is_active, theme_override, ask_table_on_scan, qr_token')
    .eq('business_id', business.id)
    .eq('slug', venueSlug)
    .maybeSingle<VenueRow>();

  if (!venue) return null;

  const venueActive = venue.is_active !== false;

  const { data: pointRows } = await supabase
    .from('service_points')
    .select('id, label, kind, qr_token, venue_id, venues ( id, name, is_active )')
    .eq('business_id', business.id)
    .eq('venue_id', venue.id)
    .eq('status', 'active')
    .order('label')
    .returns<PointRow[]>();

  const usable = venueActive ? usablePoints(pointRows ?? [], venue.id) : [];
  const open = await openBillPointIds(usable.map((row) => row.id));

  /*
   * The menu for this venue, with its per-venue availability and price overrides applied.
   * Loaded even when the venue is closed, so a guest can still see what is served there.
   */
  const categories = await loadMenu(business.id, venue.id);

  return {
    businessName: shared.businessName,
    businessSlug: shared.businessSlug,
    logoUrl: shared.logoUrl,
    primaryColor: shared.primaryColor,
    secondaryColor: shared.secondaryColor,
    tagline: shared.tagline,
    heroImages: shared.heroImages,
    aboutText: shared.aboutText,
    openingHours: shared.openingHours,
    contactPhone: shared.contactPhone,
    socialLinks: shared.socialLinks,
    menuLayout: resolveMenuLayout(
      readBranding(business.published_branding ?? business.branding ?? {}).menuLayout,
      venue.theme_override ?? null,
    ),
    venue: {
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      kind: venue.kind,
      description: venue.description ?? '',
      coverImageUrl: venue.cover_image_url,
    },
    /*
     * Client decision 2026-12-24: a venue no longer needs a table to be orderable. One
     * QR opens the venue's menu; a venue with tables asks which one. `orderable` is
     * therefore just "the venue is open" - the ask-table rules live on the QR page.
     */
    orderable: venueActive,
    closedReason: !venueActive
      ? 'This part of the business is closed right now.'
      : null,
    tables: toTables(usable, open),
    categories,
    askTableOnScan: venue.ask_table_on_scan !== false,
    qrToken: venue.qr_token ?? '',
  };
}
