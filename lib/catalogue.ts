/**
 * Catalogue pricing and availability (FR-010 – FR-014, FR-048 – FR-050).
 *
 * This module is the **single source of truth** for:
 *
 *   - what an item costs at a given venue
 *   - whether an item can be ordered at all
 *   - what a configured line (item + variant + modifiers) costs
 *
 * It is pure and database-free, for two reasons. First, it is the code most likely to
 * be wrong in a way that costs a customer money, so it must be exhaustively testable
 * without a live connection. Second, the same functions are used by the customer
 * storefront, the console preview and (in M5) the order-creation path — so there is
 * exactly one answer to "what does this cost", not three that can disagree.
 *
 * ## The rule that matters most
 *
 * FR-014: a client-submitted price is never trusted. Nothing in this module accepts a
 * price as input. `resolveLinePrice` takes the IDs of what was chosen and the stored
 * catalogue, and computes the price itself. A caller that wants to submit ₦1 has
 * nowhere to put it.
 */

import { applyBps, assertKobo } from './money';

export type MenuStatus = 'active' | 'hidden' | 'archived';

/** A venue-specific row. Absence means "business price, available everywhere". */
export interface VenueItemOverride {
  readonly venueId: string;
  readonly itemId: string;
  readonly isAvailable: boolean;
  /** NULL means "use the business price". Not zero. */
  readonly priceOverrideKobo: number | null;
}

export interface CatalogueItem {
  readonly id: string;
  readonly businessId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly basePriceKobo: number;
  readonly status: MenuStatus;
  readonly isStockTracked: boolean;
  readonly stockQty: number;
  readonly lowStockThreshold: number;
}

export interface CatalogueVariant {
  readonly id: string;
  readonly itemId: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly isDefault: boolean;
  readonly sortOrder: number;
}

export interface CatalogueModifier {
  readonly id: string;
  readonly groupId: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly isActive: boolean;
  /**
   * How many of this option a guest may add (extra beef ×3).
   *
   * **`0` or absent means unlimited.** That matches `modifier_groups.max_select`, where 0
   * already means no cap — one convention for one idea rather than a special value per
   * column. A positive number is a deliberate owner-set limit.
   */
  readonly maxQuantity?: number;
}

/**
 * Technical ceiling on one option's quantity per line.
 *
 * Not a product limit — the client asked for no limits and there are none in the UI. This
 * exists so a crafted payload cannot overflow the money arithmetic: `unitPriceKobo × qty`
 * must stay a safe integer, and an overflowed price is a money bug rather than a rejected
 * request. 999 is far above any real order and far below any overflow.
 */
export const MAX_MODIFIER_QUANTITY = 999;

export interface CatalogueModifierGroup {
  readonly id: string;
  readonly businessId: string;
  readonly name: string;
  readonly minSelect: number;
  /** 0 means no upper limit. */
  readonly maxSelect: number;
  readonly isRequired: boolean;
}

/** Why an item cannot be ordered. Distinct reasons because the UI says different things. */
export type UnavailableReason =
  | 'not_found'
  | 'archived'
  | 'hidden'
  | 'not_offered_at_venue'
  | 'out_of_stock'
  | 'inactive_category';

export type Availability =
  | { readonly available: true; readonly priceKobo: number }
  | { readonly available: false; readonly reason: UnavailableReason };

export interface AvailabilityContext {
  /**
   * The venue the customer is ordering at, when known.
   *
   * Each field explicitly allows `undefined` as well as being absent, because
   * `exactOptionalPropertyTypes` treats "property missing" and "property set to
   * undefined" as different types. Callers legitimately build this object from values
   * that may be undefined, and forcing every one of them to spread conditionally would
   * be noise around a distinction that does not matter here.
   */
  readonly venueId?: string | null | undefined;
  readonly overrides?: readonly VenueItemOverride[] | undefined;
  /** Status of the item's category. A hidden category hides its items. */
  readonly categoryStatus?: MenuStatus | undefined;
}

/**
 * What does this item cost at this venue, and may it be ordered?
 *
 * Precedence, and each step has a reason:
 *
 *   1. **Archived** beats everything. Archived means "removed from the catalogue";
 *      it must never be orderable even by a stale link or an old QR code.
 *   2. **Category inactive.** Hiding a category is how a manager closes "Breakfast"
 *      at 11am. If its items stayed orderable, the category toggle would be a lie.
 *   3. **Venue exclusion.** An explicit `is_available: false` row for this venue wins
 *      over the item's own status — that is the whole point of FR-013.
 *   4. **Stock.** A tracked item at zero is out of stock. An untracked item is never
 *      out of stock, which is why `isStockTracked` is checked before `stockQty`.
 *   5. **Price.** A venue override applies only when it is not null. Zero is a valid
 *      override (a free item at happy hour); null means "no override".
 */
export function resolveAvailability(
  item: CatalogueItem | null | undefined,
  context: AvailabilityContext = {},
): Availability {
  if (!item) return { available: false, reason: 'not_found' };

  if (item.status === 'archived') return { available: false, reason: 'archived' };

  if (context.categoryStatus !== undefined && context.categoryStatus !== 'active') {
    return { available: false, reason: 'inactive_category' };
  }

  if (item.status === 'hidden') return { available: false, reason: 'hidden' };

  const venueId = context.venueId ?? null;
  if (venueId !== null) {
    const override = (context.overrides ?? []).find(
      (row) => row.itemId === item.id && row.venueId === venueId,
    );

    if (override !== undefined && !override.isAvailable) {
      return { available: false, reason: 'not_offered_at_venue' };
    }

    if (override !== undefined && override.priceOverrideKobo !== null) {
      // Stock is still checked: a venue price does not make an item sellable.
      if (item.isStockTracked && item.stockQty <= 0) {
        return { available: false, reason: 'out_of_stock' };
      }
      return {
        available: true,
        priceKobo: assertKobo(override.priceOverrideKobo, 'venue price override'),
      };
    }
  }

  if (item.isStockTracked && item.stockQty <= 0) {
    return { available: false, reason: 'out_of_stock' };
  }

  return {
    available: true,
    priceKobo: assertKobo(item.basePriceKobo, 'base price'),
  };
}

/** Customer-facing copy for each refusal reason. */
export const UNAVAILABLE_MESSAGE: Record<UnavailableReason, string> = {
  not_found: 'This item is no longer on the menu.',
  archived: 'This item is no longer on the menu.',
  hidden: 'This item is currently unavailable.',
  not_offered_at_venue: 'This item is not served here.',
  out_of_stock: 'Sold out.',
  inactive_category: 'This section of the menu is closed right now.',
};

/**
 * Should an item with this refusal reason be ABSENT from the customer menu, or shown
 * but marked unavailable?
 *
 * The requirements draw the line explicitly, and it is not a matter of taste:
 *
 *   - FR-010 says a **hidden** item is *absent* when a customer loads the menu.
 *   - FR-013 says an item offered only at the bar is *absent* from the restaurant menu.
 *   - FR-050 / FR-048 say a zero-stock item is "hidden **or** marked sold out", and
 *     "is marked unavailable" — so a sold-out item stays visible, labelled.
 *
 * So hidden and venue-excluded items are dropped from the listing; a sold-out item is
 * kept and labelled. The resolver still refuses to *order* every one of them — this
 * function only decides what is listed.
 */
export function isAbsentFromCustomerMenu(reason: UnavailableReason): boolean {
  return reason === 'hidden' || reason === 'not_offered_at_venue';
}

/** A customer's (or staff's) choice for one line. */
export interface LineSelection {
  readonly itemId: string;
  /** The chosen variant, when the item has variants. */
  readonly variantId?: string | null;
  /** Chosen modifier option ids. Duplicates are a client bug, handled defensively. */
  readonly modifierIds?: readonly string[];
  /**
   * How many of each modifier option, keyed by option id.
   *
   * Optional so existing callers keep working; when absent every chosen option counts
   * once. This is what makes "two extra beef" expressible.
   */
  readonly modifierQuantities?: Readonly<Record<string, number>> | undefined;
  readonly quantity: number;
}

export interface PricingCatalogue {
  readonly items: readonly CatalogueItem[];
  readonly variants: readonly CatalogueVariant[];
  readonly modifierGroups: readonly CatalogueModifierGroup[];
  readonly modifiers: readonly CatalogueModifier[];
  /** Item id → attached modifier group ids. */
  readonly itemModifierGroupIds: Readonly<Record<string, readonly string[]>>;
}

export type LinePriceResult =
  | {
      readonly ok: true;
      readonly unitPriceKobo: number;
      readonly lineTotalKobo: number;
      readonly variantId: string | null;
      readonly modifierIds: readonly string[];
      /** How many of each chosen option. Always populated, defaulting to 1. */
      readonly modifierQuantities: Readonly<Record<string, number>>;
      readonly quantity: number;
    }
  | { readonly ok: false; readonly reason: string };

export const MAX_LINE_QUANTITY = 99;

/**
 * Price one configured line, entirely from the stored catalogue.
 *
 * The order of operations is deliberate:
 *
 *   base (or venue override)  →  + variant delta  →  + modifier deltas  →  × quantity
 *
 * Deltas are added to the unit price **before** multiplying, so a ₦500 modifier on
 * three units is ₦1,500 and not ₦500. Both are arithmetically the same for a whole
 * quantity, but stating it as unit-then-multiply keeps the rounding in one place if
 * a future rule ever makes the unit price fractional.
 */
export function resolveLinePrice(
  selection: LineSelection,
  catalogue: PricingCatalogue,
  availability: (item: CatalogueItem) => Availability,
): LinePriceResult {
  const item = catalogue.items.find((candidate) => candidate.id === selection.itemId);
  if (!item) return { ok: false, reason: 'not_found' };

  const available = availability(item);
  if (!available.available) return { ok: false, reason: available.reason };

  // Quantity is a positive whole number, and bounded. An unbounded quantity lets a
  // client send 2^31 and produce a total that overflows somewhere downstream.
  const quantity = selection.quantity;
  if (!Number.isInteger(quantity) || quantity < 1) {
    return { ok: false, reason: 'invalid_quantity' };
  }
  if (quantity > MAX_LINE_QUANTITY) {
    return { ok: false, reason: 'quantity_too_large' };
  }

  const itemVariants = catalogue.variants
    .filter((variant) => variant.itemId === item.id)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  let variantDelta = 0;
  let resolvedVariantId: string | null = null;

  if (itemVariants.length > 0) {
    /*
     * An item with variants requires exactly one selection (FR-011). The default is
     * offered to the UI as a pre-selection, but the server does not silently apply it:
     * a request with no variant for a variant item is refused. Applying an implicit
     * default would mean the customer is charged for a choice they did not make.
     */
    if (selection.variantId === undefined || selection.variantId === null) {
      return { ok: false, reason: 'variant_required' };
    }

    const chosen = itemVariants.find((variant) => variant.id === selection.variantId);
    // A variant id from another item must not silently price as zero.
    if (!chosen) return { ok: false, reason: 'unknown_variant' };

    variantDelta = chosen.priceDeltaKobo;
    resolvedVariantId = chosen.id;
  } else if (selection.variantId !== undefined && selection.variantId !== null) {
    // A variant supplied for an item that has none is a malformed request.
    return { ok: false, reason: 'variant_not_applicable' };
  }

  const attachedGroupIds = catalogue.itemModifierGroupIds[item.id] ?? [];
  const attachedGroups = catalogue.modifierGroups.filter((group) =>
    attachedGroupIds.includes(group.id),
  );

  // De-duplicate: sending the same modifier twice must not double the charge.
  const requestedModifierIds = [...new Set(selection.modifierIds ?? [])];

  const chosenModifiers: CatalogueModifier[] = [];
  /** How many of each chosen option. Absent means one. */
  const quantities: Record<string, number> = {};

  for (const modifierId of requestedModifierIds) {
    const modifier = catalogue.modifiers.find((candidate) => candidate.id === modifierId);
    if (!modifier) return { ok: false, reason: 'unknown_modifier' };

    const group = attachedGroups.find((candidate) => candidate.id === modifier.groupId);
    // A modifier from a group not attached to this item is a crafted request.
    if (!group) return { ok: false, reason: 'modifier_not_on_item' };

    if (!modifier.isActive) return { ok: false, reason: 'modifier_inactive' };

    /*
     * Quantity of this option.
     *
     * Read from the request but **clamped against the stored cap**, never trusted. A
     * client asking for more than a configured cap is refused rather than clamped
     * silently: a clamp would charge a number the customer never agreed to.
     *
     * A cap of `0` means unlimited, matching `modifier_groups.max_select`. There is
     * still a technical ceiling of 999 — not a product limit, but an integer-overflow
     * guard, because a payload claiming 2^31 extras would overflow the money arithmetic
     * and an overflowed price is a money bug.
     */
    const requested = selection.modifierQuantities?.[modifierId] ?? 1;
    if (!Number.isInteger(requested) || requested < 1) {
      return { ok: false, reason: `invalid_modifier_quantity:${modifierId}` };
    }

    const cap = modifier.maxQuantity ?? 0;
    const effectiveCap = cap <= 0 ? MAX_MODIFIER_QUANTITY : Math.min(cap, MAX_MODIFIER_QUANTITY);

    if (requested > effectiveCap) {
      return { ok: false, reason: `modifier_quantity_exceeded:${modifierId}` };
    }

    quantities[modifierId] = requested;
    chosenModifiers.push(modifier);
  }

  // Enforce each attached group's min/max against what was actually chosen. This is
  // the check FR-011's acceptance criterion depends on: a required group that is
  // skipped must fail here, on the server, not just be greyed out in the browser.
  //
  // Counting uses distinct options, not total quantity: `maxSelect` caps how many
  // *different* extras may be combined. "Two extra beef" is one choice, not two.
  for (const group of attachedGroups) {
    const count = chosenModifiers.filter((modifier) => modifier.groupId === group.id).length;

    if (group.isRequired && count < group.minSelect) {
      return { ok: false, reason: `required_group_unmet:${group.id}` };
    }
    if (count < group.minSelect) {
      return { ok: false, reason: `group_min_unmet:${group.id}` };
    }
    // maxSelect of 0 means unlimited.
    if (group.maxSelect > 0 && count > group.maxSelect) {
      return { ok: false, reason: `group_max_exceeded:${group.id}` };
    }
  }

  const modifierDelta = chosenModifiers.reduce(
    (sum, modifier) => sum + modifier.priceDeltaKobo * (quantities[modifier.id] ?? 1),
    0,
  );

  const unitPriceKobo = available.priceKobo + variantDelta + modifierDelta;
  // A combination whose deltas push the price below zero is a data error, not a
  // discount. Refuse rather than charge a negative amount.
  if (unitPriceKobo < 0) return { ok: false, reason: 'negative_price' };

  return {
    ok: true,
    unitPriceKobo: assertKobo(unitPriceKobo, 'unit price'),
    lineTotalKobo: unitPriceKobo * quantity,
    variantId: resolvedVariantId,
    modifierIds: requestedModifierIds,
    modifierQuantities: quantities,
    quantity,
  };
}

/**
 * Should this item raise a low-stock alert right now?
 *
 * Called after a sale. The rule is "crossed the threshold", not "is below it", so a
 * single crossing raises one alert rather than one per subsequent sale. Replenishing
 * above the threshold clears the marker, so the next crossing alerts again.
 *
 * An untracked item never alerts: there is no quantity to be low.
 */
export function shouldRaiseLowStockAlert(item: {
  readonly isStockTracked: boolean;
  readonly stockQty: number;
  readonly lowStockThreshold: number;
  readonly lowStockAlertedAt: string | null;
}): boolean {
  if (!item.isStockTracked) return false;
  if (item.lowStockThreshold <= 0) return false;
  if (item.lowStockAlertedAt !== null) return false;
  return item.stockQty <= item.lowStockThreshold;
}

/**
 * New `low_stock_alerted_at` value after a stock change.
 *
 * The marker exists so one crossing raises one alert. Without it, every sale of an
 * already-low item would raise another alert and the manager would stop reading them.
 *
 * Returns:
 *   `now`       — the item is at or below its threshold and was not alerted: set it.
 *   `null`      — the item is above its threshold (or no longer tracked): clear it, so
 *                 the next crossing alerts again.
 *   `undefined` — nothing to change: still low and already alerted.
 *
 * @param after  the item's state *after* the stock change
 */
export function nextAlertMarker(
  after: { readonly stockQty: number; readonly lowStockAlertedAt: string | null },
  config: { readonly isStockTracked: boolean; readonly lowStockThreshold: number },
  now: string,
): string | null | undefined {
  // Not tracked, or no threshold configured: there is no such thing as "low".
  if (!config.isStockTracked || config.lowStockThreshold <= 0) {
    return after.lowStockAlertedAt === null ? undefined : null;
  }

  // Replenished above the threshold — clear, so the next crossing alerts again.
  if (after.stockQty > config.lowStockThreshold) {
    return after.lowStockAlertedAt === null ? undefined : null;
  }

  // At or below the threshold. Alert once.
  return after.lowStockAlertedAt === null ? now : undefined;
}

/**
 * Tax and service charge for a line total, in basis points.
 *
 * Kept here rather than in M5 because it is catalogue configuration: a business sets
 * its rates once and every price display must agree with the checkout.
 *
 * Order matters and is fixed by the requirements: service charge is computed on the
 * discounted subtotal, and tax on subtotal + service charge. Doing it in the other
 * order changes the customer's total.
 */
export interface ChargesInput {
  readonly subtotalKobo: number;
  readonly discountKobo?: number;
  /** 0 when the business does not charge service. */
  readonly serviceChargeBps?: number;
  /** 0 when VAT does not apply (see Open question Q2). */
  readonly taxBps?: number;
}

export interface ChargesResult {
  readonly subtotalKobo: number;
  readonly discountKobo: number;
  readonly netSubtotalKobo: number;
  readonly serviceChargeKobo: number;
  readonly taxKobo: number;
  readonly totalKobo: number;
  /** The value commission is calculated on: ex-tax, ex-service, after discount. */
  readonly commissionableKobo: number;
}

export function computeCharges(input: ChargesInput): ChargesResult {
  const subtotal = assertKobo(input.subtotalKobo, 'subtotal');
  const discount = assertKobo(input.discountKobo ?? 0, 'discount');

  // A discount larger than the subtotal is refused rather than clamped silently:
  // clamping would hide a pricing bug and the customer would pay ₦0 for a real order.
  if (discount > subtotal) {
    throw new Error('discount cannot exceed the subtotal');
  }

  const netSubtotal = subtotal - discount;
  const serviceCharge = applyBps(netSubtotal, input.serviceChargeBps ?? 0);
  const tax = applyBps(netSubtotal + serviceCharge, input.taxBps ?? 0);

  return {
    subtotalKobo: subtotal,
    discountKobo: discount,
    netSubtotalKobo: netSubtotal,
    serviceChargeKobo: serviceCharge,
    taxKobo: tax,
    totalKobo: netSubtotal + serviceCharge + tax,
    // Per requirements: commission is on the goods, not on tax or service charge.
    commissionableKobo: netSubtotal,
  };
}
