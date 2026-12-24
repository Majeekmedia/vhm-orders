/**
 * Customer-facing menu data (FR-010, FR-013, FR-015, FR-016).
 *
 * Loads one business's sellable menu for one service point, shaped for the customer page.
 *
 * ## What this deliberately does NOT do
 *
 * It does not accept a business id from anywhere. The slug comes from the resolved path
 * and the token from the QR, and both are resolved here against the database. A caller
 * cannot ask for another business's menu by changing a parameter, because there is no
 * parameter to change.
 *
 * ## Why availability is computed here, not in the component
 *
 * `resolveAvailability` needs the venue override and the category status together. Doing
 * it in the component would mean the same rule implemented twice — once for the menu and
 * once for the order — and the order is the one that takes money. One implementation,
 * used by both.
 */

import { getServiceClient } from './supabase';
import { findJoinableBill } from './sessions';
import { buildCategoryTree, pruneEmptyCategories } from './menu-tree';
import { readPublishedTheme } from './published-branding';
import { readBranding, resolveMenuLayout, type MenuLayout } from './branding';
import {
  isAbsentFromCustomerMenu,
  resolveAvailability,
  type CatalogueItem,
  type CatalogueModifier,
  type CatalogueModifierGroup,
  type CatalogueVariant,
  type VenueItemOverride,
} from './catalogue';

export interface CustomerMenuItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Null when the item exists but cannot be ordered right now. */
  readonly priceKobo: number | null;
  readonly unavailableReason: string | null;
  /** Photo, if the business has set one. https or root-relative, validated elsewhere. */
  readonly imageUrl: string | null;
  /** True for a chef's pick. Drives the featured row on the menu. */
  readonly isFeatured: boolean;
  /** Editorial badges such as "Signature". */
  readonly tags: readonly string[];
  readonly variants: readonly {
    readonly id: string;
    readonly name: string;
    readonly priceDeltaKobo: number;
    readonly isDefault: boolean;
  }[];
  readonly modifierGroups: readonly {
    readonly id: string;
    readonly name: string;
    readonly minSelect: number;
    readonly maxSelect: number;
    readonly isRequired: boolean;
    readonly options: readonly {
      readonly id: string;
      readonly name: string;
      readonly priceDeltaKobo: number;
      /** How many of this option may be added (extra beef ×3). */
      readonly maxQuantity: number;
    }[];
  }[];
}

export interface CustomerMenuCategory {
  readonly id: string;
  readonly name: string;
  /**
   * The parent category when this is a sub-category (Drinks > Alcoholic), else null.
   *
   * Retrieved from the row so the customer menu can nest chips one level, and so the
   * console and staff screens can indent. One level only - the database refuses deeper.
   */
  readonly parentId: string | null;
  readonly items: readonly CustomerMenuItem[];
  /** Sub-categories, in menu order. Empty for a leaf or a flat menu. */
  readonly children: readonly CustomerMenuCategory[];
}

export interface CustomerMenu {
  readonly businessName: string;
  readonly businessSlug: string;
  /** Business logo URL, or null when the owner has not set one. */
  readonly logoUrl: string | null;
  readonly tagline: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  /** FR-008: the layout the business chose, or this venue's override when set. */
  readonly menuLayout: MenuLayout;
  /** FR-007 content fields. Empty/null when the owner has not set them. */
  readonly aboutText: string;
  readonly openingHours: string;
  readonly contactPhone: string | null;
  readonly socialLinks: readonly string[];
  readonly servicePointLabel: string | null;
  readonly servicePointKind: string | null;
  readonly categories: readonly CustomerMenuCategory[];
  /** True only when the QR points at a point staff have opened for this shift. */
  readonly orderable: boolean;
  readonly closedReason: string | null;
  /**
   * What the customer is charged beyond the goods (FR-025).
   *
   * Passed down so the cart can show the same lines the server will compute. The server
   * is still the authority — this exists so the customer is not surprised at checkout,
   * not so the browser can decide anything.
   */
  readonly charges: {
    /** Flat platform fee in kobo, shown as its own labelled line. */
    readonly serviceFeeKobo: number;
    readonly serviceChargeBps: number;
    readonly taxBps: number;
  };
  /**
   * A bill already open at this table, if any (FR-017).
   *
   * Present means the guest is offered a choice: join it, or order separately. Null is the
   * common case — an empty table, or one whose bill is already settled.
   */
  readonly joinableBill: {
    readonly orderId: string;
    readonly reference: string;
    readonly itemCount: number;
    readonly totalFormatted: string;
    readonly openedBy: string;
  } | null;
  /** Hero photos in order: the cover first, then any extra slides (FR-007). */
  readonly heroImages: readonly string[];
  /** Whether the menu shows a chef's-picks row (businesses.show_featured). */
  readonly showFeatured: boolean;
  /** Whether the menu shows popular/new tabs (businesses.show_menu_tabs). */
  readonly showMenuTabs: boolean;
}

/** One table/room a guest can name on a venue QR page. */
export interface ScanTable {
  readonly id: string;
  readonly label: string;
  readonly kind: string;
}

/**
 * The menu for a scanned venue QR (client decision 2026-12-24).
 *
 * One venue QR opens the venue's menu. If the venue has tables and the owner has left
 * `ask_table_on_scan` on, the guest is asked which table they are at - the answer is
 * recorded on the order, so staff know where to carry the food. A venue with no tables
 * (a court, a hotel reception) simply never asks.
 */
export interface QrScanMenu extends CustomerMenu {
  /** The token the page was loaded with - posted back so the server can re-resolve it. */
  readonly qrToken: string;
  readonly venueId: string;
  readonly venueName: string;
  readonly venueSlug: string;
  /** The tables the guest may name. Empty when the venue has none. */
  readonly tables: readonly ScanTable[];
  /** The table already established (?table= or a legacy per-table sticker), else null. */
  readonly chosenTable: ScanTable | null;
  /** True when the guest still has to answer "which table?" before ordering. */
  readonly needsTable: boolean;
  /** True when the owner has asked for the table prompt on this venue. */
  readonly askTableOnScan: boolean;
}

interface VenueScanRow {
  id: string;
  slug: string;
  name: string;
  is_active: boolean;
  ask_table_on_scan: boolean;
  theme_override: Record<string, unknown> | null;
}

interface ServicePointRow {
  id: string;
  label: string;
  kind: string;
  status: string;
  venue_id: string;
  venues: {
    id: string;
    slug: string;
    name: string;
    is_active: boolean;
    ask_table_on_scan: boolean;
    /** FR-008: optional per-venue theme override (may carry menuLayout). */
    theme_override: Record<string, unknown> | null;
  } | null;
}

/**
 * Resolve a scanned QR token to its venue, then build the menu for that venue.
 *
 * The token may be a **venue** token (the one printed today) or a legacy **service
 * point** token (a sticker printed before 2026-12-24). A legacy token resolves to its
 * venue with that table already chosen, so an old sticker keeps working.
 *
 * Returns null when the token matches nothing in this business — the caller renders
 * "this QR is not valid" rather than an empty menu, because an empty menu looks like the
 * business has nothing to sell.
 *
 * `tableId` is the guest's answer to "which table?" (`?table=<servicePointId>`). It is
 * validated against this venue: a table from another venue is ignored rather than
 * honoured.
 */
export async function loadQrScanMenu(
  slug: string,
  qrToken: string,
  tableId: string | null = null,
): Promise<QrScanMenu | null> {
  const supabase = getServiceClient();

  const { data: business } = await supabase
    .from('businesses')
    .select(
      'id, slug, name, status, published_branding, branding, service_fee_kobo, cover_image_url, cover_image_urls',
    )
    .eq('slug', slug)
    .maybeSingle<{
      id: string;
      slug: string;
      name: string;
      status: string;
      published_branding: Record<string, unknown> | null;
      branding: Record<string, unknown> | null;
      service_fee_kobo: number;
      cover_image_url: string | null;
      cover_image_urls: string[] | null;
    }>();

  // A suspended or pending business must not serve a menu at all.
  if (!business || business.status !== 'active') return null;

  /*
   * 1. Venue token (the printed QR).
   */
  const { data: venueByToken } = await supabase
    .from('venues')
    .select('id, slug, name, is_active, ask_table_on_scan, theme_override')
    .eq('qr_token', qrToken)
    .eq('business_id', business.id)
    .maybeSingle<VenueScanRow>();

  let venue: VenueScanRow | null = venueByToken ?? null;
  /** A legacy per-table sticker names its table; a venue QR names none. */
  let legacyPointId: string | null = null;

  /*
   * 2. Legacy service point token. Kept so a sticker printed before the venue QR
   *    decision keeps working - it opens the same venue page, with that table chosen.
   */
  if (!venue) {
    const { data: point } = await supabase
      .from('service_points')
      .select('id, venue_id, venues ( id, slug, name, is_active, ask_table_on_scan, theme_override )')
      .eq('qr_token', qrToken)
      .eq('business_id', business.id)
      .maybeSingle<ServicePointRow>();

    if (point?.venues) {
      venue = { ...point.venues };
      legacyPointId = point.id;
    }
  }

  if (!venue) return null;

  /*
   * The tables a guest may name: active points of this venue, in the owner's order.
   * A venue with none (a court, a hotel desk) skips the prompt entirely.
   */
  const { data: pointRows } = await supabase
    .from('service_points')
    .select('id, label, kind, status')
    .eq('business_id', business.id)
    .eq('venue_id', venue.id)
    .eq('status', 'active')
    .order('label')
    .returns<{ id: string; label: string; kind: string; status: string }[]>();

  const tables: ScanTable[] = (pointRows ?? []).map((row) => ({
    id: row.id,
    label: row.label,
    kind: row.kind,
  }));

  /*
   * Which table is established: the legacy sticker's own, else a valid ?table= answer.
   * A table id from another venue is ignored rather than honoured.
   */
  const requested = legacyPointId ?? tableId;
  const chosenTable = requested === null ? null : tables.find((table) => table.id === requested) ?? null;

  const askTableOnScan = venue.ask_table_on_scan !== false;
  const needsTable = askTableOnScan && tables.length > 0 && chosenTable === null;

  const menu = await loadMenu(business.id, venue.id);

  const branding = business.published_branding ?? business.branding ?? {};
  const content = readPublishedTheme(branding);
  /*
   * FR-008: the business-level layout, with the venue's optional override applied.
   * The business value comes from the published theme, so an unpublished draft does
   * not change the customer site.
   */
  const businessLayout = readBranding(branding).menuLayout;
  const menuLayout = resolveMenuLayout(businessLayout, venue.theme_override ?? null);
  const rawLogo = typeof branding['logoUrl'] === 'string' ? branding['logoUrl'] : '';
  // Same rule as hero images: https or a root-relative path only.
  const logoUrl =
    rawLogo !== '' && (rawLogo.startsWith('https://') || (rawLogo.startsWith('/') && !rawLogo.startsWith('//')))
      ? rawLogo
      : null;
  const readColour = (key: string, fallback: string): string => {
    const value = branding[key];
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
  };

  /*
   * A presentation toggle. Defaults to TRUE: a business that has never opened the
   * setting should get the richer menu, not the poorest one. Only an explicit `false`
   * turns a section off.
   */
  const readFlag = (key: string): boolean => branding[key] !== false;

  /*
   * FR-016: the venue must be open for ordering, and - when a table has been named - that
   * table must be open too. The menu is still shown either way; adding to a cart is
   * blocked with the reason stated.
   */
  const venueActive = venue.is_active;
  const tableOpen = chosenTable !== null;
  const orderable = venueActive && (!askTableOnScan || tables.length === 0 || tableOpen);

  const closedReason = orderable
    ? null
    : !venueActive
      ? 'This part of the business is closed right now.'
      : 'This table is not open for ordering yet. Please ask a member of staff.';

  /*
   * FR-017: is there another party's bill open at this table? Only meaningful when a
   * table has been named - a venue-level order has no shared bill to join.
   */
  const existingBill =
    orderable && chosenTable !== null ? await findJoinableBill(business.id, chosenTable.id) : null;

  return {
    businessName: business.name,
    businessSlug: business.slug,
    logoUrl,
    tagline: typeof branding['tagline'] === 'string' ? branding['tagline'] : '',
    primaryColor: readColour('primaryColor', '#0f172a'),
    secondaryColor: readColour('secondaryColor', '#334155'),
    menuLayout,
    aboutText: content.aboutText,
    openingHours: content.openingHours,
    contactPhone: content.contactPhone,
    socialLinks: content.socialLinks,
    servicePointLabel: chosenTable?.label ?? null,
    servicePointKind: chosenTable?.kind ?? null,
    categories: menu,
    orderable,
    closedReason,
    charges: {
      serviceFeeKobo: business.service_fee_kobo,
      // Not yet configurable per business; both default off until the client answers Q2.
      serviceChargeBps: 0,
      taxBps: 0,
    },
    /*
     * The token itself is deliberately NOT included. It belongs to whoever opened the
     * order and is never rendered into a page that a passing stranger can load — the QR
     * is stuck to the table, so a page load proves only that they can see the table. The
     * guest's own token comes from their own browser storage.
     */
    joinableBill: existingBill
      ? {
          orderId: existingBill.orderId,
          reference: existingBill.reference,
          itemCount: existingBill.itemCount,
          totalFormatted: existingBill.totalFormatted,
          openedBy: existingBill.openedBy,
        }
      : null,
    /*
     * Hero slides: the cover first, then any extra photos, de-duplicated and filtered to
     * safe URLs. An empty array is normal - the hero then renders as a tinted panel.
     */
    heroImages: [business.cover_image_url, ...(business.cover_image_urls ?? [])]
      .filter((url): url is string => typeof url === 'string')
      .filter((url) => /^https:\/\//.test(url) || url.startsWith('/'))
      .filter((url, index, all) => all.indexOf(url) === index),
    /*
     * Both default true in the database, so a business that has never opened the setting
     * still gets the richer menu. The owner can turn either off in the branding editor.
     */
    showFeatured: readFlag('showFeatured'),
    showMenuTabs: readFlag('showMenuTabs'),
    qrToken,
    venueId: venue.id,
    venueName: venue.name,
    venueSlug: venue.slug,
    tables,
    chosenTable,
    needsTable,
    askTableOnScan,
  };
}

/** Load the sellable menu for a business at a venue (or with no venue). */
export async function loadMenu(
  businessId: string,
  venueId: string | null,
): Promise<CustomerMenuCategory[]> {
  const supabase = getServiceClient();

  const [{ data: categories }, { data: itemRows }, { data: overrideRows }] = await Promise.all([
    supabase
      .from('menu_categories')
      .select('id, name, status, sort_order, parent_id')
      .eq('business_id', businessId)
      .neq('status', 'archived')
      .order('sort_order')
      .returns<{ id: string; name: string; status: 'active' | 'hidden' | 'archived'; sort_order: number; parent_id: string | null }[]>(),
    supabase
      .from('menu_items')
      .select(
        'id, name, description, base_price_kobo, status, is_stock_tracked, stock_qty, low_stock_threshold, sort_order, category_id, station_id, image_url, is_featured, tags, stations ( name )',
      )
      .eq('business_id', businessId)
      .neq('status', 'archived')
      .order('sort_order')
      .returns<
        {
          id: string;
          name: string;
          description: string;
          image_url: string | null;
          is_featured: boolean;
          tags: string[] | null;
          base_price_kobo: number;
          status: 'active' | 'hidden' | 'archived';
          is_stock_tracked: boolean;
          stock_qty: number;
          low_stock_threshold: number;
          sort_order: number;
          category_id: string;
          station_id: string | null;
          stations: { name: string } | null;
        }[]
      >(),
    venueId
      ? supabase
          .from('venue_items')
          .select('venue_id, item_id, is_available, price_override_kobo')
          .eq('venue_id', venueId)
          .returns<{ venue_id: string; item_id: string; is_available: boolean; price_override_kobo: number | null }[]>()
      : Promise.resolve({ data: [] as { venue_id: string; item_id: string; is_available: boolean; price_override_kobo: number | null }[] }),
  ]);

  const itemIds = (itemRows ?? []).map((row) => row.id);

  const [{ data: variantRows }, { data: groupRows }, { data: modifierRows }, { data: linkRows }] =
    await Promise.all([
      itemIds.length > 0
        ? supabase
            .from('menu_variants')
            .select('id, item_id, name, price_delta_kobo, is_default, sort_order')
            .in('item_id', itemIds)
            .order('sort_order')
            .returns<{ id: string; item_id: string; name: string; price_delta_kobo: number; is_default: boolean; sort_order: number }[]>()
        : Promise.resolve({ data: [] as never[] }),
      supabase
        .from('modifier_groups')
        .select('id, business_id, name, min_select, max_select, is_required, sort_order')
        .eq('business_id', businessId)
        .order('sort_order')
        .returns<{ id: string; business_id: string; name: string; min_select: number; max_select: number; is_required: boolean; sort_order: number }[]>(),
      supabase
        .from('modifiers')
        .select('id, group_id, name, price_delta_kobo, is_active, max_quantity, sort_order')
        .order('sort_order')
        .returns<{ id: string; group_id: string; name: string; price_delta_kobo: number; is_active: boolean; max_quantity: number; sort_order: number }[]>(),
      itemIds.length > 0
        ? supabase
            .from('item_modifier_groups')
            .select('item_id, group_id')
            .in('item_id', itemIds)
            .returns<{ item_id: string; group_id: string }[]>()
        : Promise.resolve({ data: [] as never[] }),
    ]);

  const overrides: VenueItemOverride[] = (overrideRows ?? []).map((row) => ({
    venueId: row.venue_id,
    itemId: row.item_id,
    isAvailable: row.is_available,
    priceOverrideKobo: row.price_override_kobo,
  }));

  const categoryStatus = new Map(
    (categories ?? []).map((row) => [row.id, row.status] as const),
  );

  const variantsByItem = new Map<string, CatalogueVariant[]>();
  for (const row of variantRows ?? []) {
    const list = variantsByItem.get(row.item_id) ?? [];
    list.push({
      id: row.id,
      itemId: row.item_id,
      name: row.name,
      priceDeltaKobo: row.price_delta_kobo,
      isDefault: row.is_default,
      sortOrder: row.sort_order,
    });
    variantsByItem.set(row.item_id, list);
  }

  const groupsById = new Map<string, CatalogueModifierGroup>(
    (groupRows ?? []).map((row) => [
      row.id,
      {
        id: row.id,
        businessId: row.business_id,
        name: row.name,
        minSelect: row.min_select,
        maxSelect: row.max_select,
        isRequired: row.is_required,
      },
    ]),
  );

  const modifiersByGroup = new Map<string, CatalogueModifier[]>();
  for (const row of modifierRows ?? []) {
    if (!row.is_active) continue;
    const list = modifiersByGroup.get(row.group_id) ?? [];
    list.push({
      id: row.id,
      groupId: row.group_id,
      name: row.name,
      priceDeltaKobo: row.price_delta_kobo,
      isActive: row.is_active,
      maxQuantity: row.max_quantity,
    });
    modifiersByGroup.set(row.group_id, list);
  }

  const groupsByItem = new Map<string, string[]>();
  for (const row of linkRows ?? []) {
    const list = groupsByItem.get(row.item_id) ?? [];
    list.push(row.group_id);
    groupsByItem.set(row.item_id, list);
  }

  const itemsByCategory = new Map<string, CustomerMenuItem[]>();

  for (const row of itemRows ?? []) {
    const catalogueItem: CatalogueItem = {
      id: row.id,
      businessId,
      categoryId: row.category_id,
      name: row.name,
      basePriceKobo: row.base_price_kobo,
      status: row.status,
      isStockTracked: row.is_stock_tracked,
      stockQty: row.stock_qty,
      lowStockThreshold: row.low_stock_threshold,
    };

    const availability = resolveAvailability(catalogueItem, {
      venueId,
      overrides,
      categoryStatus: categoryStatus.get(row.category_id),
    });

    /*
     * FR-010 and FR-013: a hidden item, or an item this venue does not offer, is ABSENT
     * from the customer menu — not listed with a label. FR-050/FR-048 keep a sold-out
     * item visible ("hidden or marked sold out", "is marked unavailable"), so the
     * resolver's refusal is only turned into an omission for those two reasons.
     *
     * The order path still refuses these items independently, so skipping them here is
     * about what a guest sees, not about safety.
     */
    if (!availability.available && isAbsentFromCustomerMenu(availability.reason)) {
      continue;
    }

    const attachedGroups = (groupsByItem.get(row.id) ?? [])
      .map((groupId) => groupsById.get(groupId))
      .filter((group): group is CatalogueModifierGroup => group !== undefined);

    const view: CustomerMenuItem = {
      id: row.id,
      name: row.name,
      description: row.description,
      priceKobo: availability.available ? availability.priceKobo : null,
      // The reason only; the customer-facing sentence is chosen in the component so the
      // wording can change without touching this loader.
      unavailableReason: availability.available ? null : availability.reason,
      /*
       * Only https or a root-relative path is passed on. A javascript: src in an img is
       * a real injection, and this is the last place the value can be checked before it
       * reaches the DOM.
       */
      imageUrl:
        row.image_url !== null && (/^https:\/\//.test(row.image_url) || row.image_url.startsWith('/'))
          ? row.image_url
          : null,
      isFeatured: row.is_featured,
      tags: (row.tags ?? []).filter((tag) => typeof tag === 'string').slice(0, 3),
      variants: (variantsByItem.get(row.id) ?? []).map((variant) => ({
        id: variant.id,
        name: variant.name,
        priceDeltaKobo: variant.priceDeltaKobo,
        isDefault: variant.isDefault,
      })),
      modifierGroups: attachedGroups.map((group) => ({
        id: group.id,
        name: group.name,
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        isRequired: group.isRequired,
        options: (modifiersByGroup.get(group.id) ?? []).map((modifier) => ({
          id: modifier.id,
          name: modifier.name,
          priceDeltaKobo: modifier.priceDeltaKobo,
          maxQuantity: modifier.maxQuantity ?? 1,
        })),
      })),
    };

    const bucket = itemsByCategory.get(row.category_id) ?? [];
    bucket.push(view);
    itemsByCategory.set(row.category_id, bucket);
  }

  /*
   * A hidden category is omitted entirely from the customer menu rather than shown
   * empty. Closing "Breakfast" at 11am should remove it, not leave a heading with
   * nothing under it — and its items are already marked unavailable by the resolver, so
   * omitting the heading loses no safety.
   *
   * A sub-category follows its parent: if "Drinks" is hidden, its "Alcoholic" child is
   * closed too, rather than being promoted to a top-level chip on its own. The parent
   * carries the closure, so hiding it must close the whole section.
   */
  const allCategories = categories ?? [];
  const statusById = new Map(allCategories.map((row) => [row.id, row.status] as const));

  const active = allCategories.filter((category) => {
    if (category.status !== 'active') return false;
    if (category.parent_id === null) return true;
    return statusById.get(category.parent_id) === 'active';
  });

  const tree = buildCategoryTree(
    active.map((category) => ({
      id: category.id,
      name: category.name,
      parentId: category.parent_id,
      items: itemsByCategory.get(category.id) ?? [],
    })),
  );

  return pruneEmptyCategories(tree).map(function toMenuCategory(node): CustomerMenuCategory {
    return {
      id: node.id,
      name: node.name,
      parentId: node.parentId,
      items: node.items,
      children: node.children.map(toMenuCategory),
    };
  });
}
