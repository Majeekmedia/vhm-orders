import { describe, expect, it } from 'vitest';
import {
  MAX_LINE_QUANTITY,
  computeCharges,
  isAbsentFromCustomerMenu,
  nextAlertMarker,
  resolveAvailability,
  resolveLinePrice,
  shouldRaiseLowStockAlert,
  type CatalogueItem,
  type CatalogueModifier,
  type CatalogueModifierGroup,
  type CatalogueVariant,
  type PricingCatalogue,
} from './catalogue';

/**
 * These tests cover the code most likely to cost a customer money if wrong.
 *
 * The cases are chosen around the acceptance criteria in the requirements:
 *   FR-011 — a required variant cannot be skipped
 *   FR-013 — a bar price override does not change the restaurant price
 *   FR-014 — a tampered price is ignored
 *   FR-050 — a zero-stock item is refused server-side
 */

const KITCHEN = '11111111-1111-1111-1111-111111111111';
const BAR = '22222222-2222-2222-2222-222222222222';

function item(overrides: Partial<CatalogueItem> = {}): CatalogueItem {
  return {
    id: 'item-1',
    businessId: 'biz-1',
    categoryId: 'cat-1',
    name: 'Jollof Rice',
    basePriceKobo: 500_000, // ₦5,000
    status: 'active',
    isStockTracked: false,
    stockQty: 0,
    lowStockThreshold: 0,
    ...overrides,
  };
}

function emptyCatalogue(overrides: Partial<PricingCatalogue> = {}): PricingCatalogue {
  return {
    items: [],
    variants: [],
    modifierGroups: [],
    modifiers: [],
    itemModifierGroupIds: {},
    ...overrides,
  };
}

describe('availability — why an item cannot be ordered', () => {
  it('an active untracked item is available at its base price', () => {
    const result = resolveAvailability(item());
    expect(result).toEqual({ available: true, priceKobo: 500_000 });
  });

  it('a missing item is not_found, never available', () => {
    expect(resolveAvailability(null)).toEqual({ available: false, reason: 'not_found' });
    expect(resolveAvailability(undefined)).toEqual({ available: false, reason: 'not_found' });
  });

  it('an archived item is refused, even with stock', () => {
    const result = resolveAvailability(
      item({ status: 'archived', isStockTracked: true, stockQty: 50 }),
    );
    expect(result).toEqual({ available: false, reason: 'archived' });
  });

  it('a hidden item is refused', () => {
    expect(resolveAvailability(item({ status: 'hidden' }))).toEqual({
      available: false,
      reason: 'hidden',
    });
  });

  it('hiding the category hides its items (FR-010)', () => {
    // Closing "Breakfast" at 11am must actually close it.
    const result = resolveAvailability(item(), { categoryStatus: 'hidden' });
    expect(result).toEqual({ available: false, reason: 'inactive_category' });
  });

  it('archived beats a hidden category, so the reason is the most fundamental one', () => {
    const result = resolveAvailability(item({ status: 'archived' }), {
      categoryStatus: 'hidden',
    });
    expect(result).toEqual({ available: false, reason: 'archived' });
  });
});

describe('availability — stock (FR-050)', () => {
  it('a tracked item at zero is out of stock', () => {
    const result = resolveAvailability(item({ isStockTracked: true, stockQty: 0 }));
    expect(result).toEqual({ available: false, reason: 'out_of_stock' });
  });

  it('a tracked item with stock is available', () => {
    const result = resolveAvailability(item({ isStockTracked: true, stockQty: 3 }));
    expect(result).toEqual({ available: true, priceKobo: 500_000 });
  });

  it('an untracked item is never out of stock, whatever stockQty says', () => {
    // stockQty is meaningless when untracked; reading it would hide the whole menu.
    const result = resolveAvailability(item({ isStockTracked: false, stockQty: 0 }));
    expect(result.available).toBe(true);
  });

  it('negative stock cannot be reached through this function', () => {
    // The column has a check constraint, but a defensive read costs nothing.
    const result = resolveAvailability(item({ isStockTracked: true, stockQty: -5 }));
    expect(result).toEqual({ available: false, reason: 'out_of_stock' });
  });
});

describe('availability — per-venue pricing (FR-013)', () => {
  const overrides = [
    { venueId: BAR, itemId: 'item-1', isAvailable: true, priceOverrideKobo: 600_000 },
    { venueId: KITCHEN, itemId: 'item-1', isAvailable: false, priceOverrideKobo: null },
  ];

  it('the bar price override applies at the bar', () => {
    const result = resolveAvailability(item(), { venueId: BAR, overrides });
    expect(result).toEqual({ available: true, priceKobo: 600_000 });
  });

  it('the bar override does NOT change the restaurant price', () => {
    // FR-013's acceptance criterion, both halves.
    const atRestaurant = resolveAvailability(item(), { venueId: KITCHEN, overrides });
    expect(atRestaurant).toEqual({ available: false, reason: 'not_offered_at_venue' });

    const noVenue = resolveAvailability(item(), { overrides });
    expect(noVenue).toEqual({ available: true, priceKobo: 500_000 });
  });

  it('a venue with no override row uses the business price', () => {
    const result = resolveAvailability(item(), { venueId: 'other-venue', overrides });
    expect(result).toEqual({ available: true, priceKobo: 500_000 });
  });

  it('a zero override is a real price, not "no override"', () => {
    // Happy hour: free. Confusing null with 0 would give food away.
    const result = resolveAvailability(item(), {
      venueId: BAR,
      overrides: [{ venueId: BAR, itemId: 'item-1', isAvailable: true, priceOverrideKobo: 0 }],
    });
    expect(result).toEqual({ available: true, priceKobo: 0 });
  });

  it('a null override falls through to the business price', () => {
    const result = resolveAvailability(item(), {
      venueId: BAR,
      overrides: [{ venueId: BAR, itemId: 'item-1', isAvailable: true, priceOverrideKobo: null }],
    });
    expect(result).toEqual({ available: true, priceKobo: 500_000 });
  });

  it('an override for a DIFFERENT item is ignored', () => {
    const result = resolveAvailability(item(), {
      venueId: BAR,
      overrides: [
        { venueId: BAR, itemId: 'item-other', isAvailable: false, priceOverrideKobo: 1 },
      ],
    });
    expect(result).toEqual({ available: true, priceKobo: 500_000 });
  });

  it('a venue price does not make an out-of-stock item sellable', () => {
    const result = resolveAvailability(item({ isStockTracked: true, stockQty: 0 }), {
      venueId: BAR,
      overrides,
    });
    expect(result).toEqual({ available: false, reason: 'out_of_stock' });
  });
});

describe('line pricing — variants (FR-011)', () => {
  const variants: CatalogueVariant[] = [
    { id: 'v-half', itemId: 'item-1', name: 'Half', priceDeltaKobo: 0, isDefault: true, sortOrder: 0 },
    { id: 'v-full', itemId: 'item-1', name: 'Full', priceDeltaKobo: 70_000, isDefault: false, sortOrder: 1 },
  ];

  const catalogue = emptyCatalogue({ items: [item()], variants });
  const alwaysAvailable = () => ({ available: true, priceKobo: 500_000 }) as const;

  it('a chosen variant adds its delta', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', variantId: 'v-full', quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result.ok && result.unitPriceKobo).toBe(570_000);
  });

  it('omitting the variant on a variant item is refused, not defaulted', () => {
    // Charging the customer for a default they did not choose is worse than an error.
    const result = resolveLinePrice({ itemId: 'item-1', quantity: 1 }, catalogue, alwaysAvailable);
    expect(result).toEqual({ ok: false, reason: 'variant_required' });
  });

  it('an unknown variant id is refused, not priced at zero', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', variantId: 'v-does-not-exist', quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'unknown_variant' });
  });

  it('a variant belonging to another item is refused', () => {
    const otherCatalogue = emptyCatalogue({
      items: [item(), item({ id: 'item-2', name: 'Fried Rice' })],
      variants,
    });
    const result = resolveLinePrice(
      { itemId: 'item-2', variantId: 'v-full', quantity: 1 },
      otherCatalogue,
      alwaysAvailable,
    );
    // Item-2 has no variants of its own, so a variant id supplied for it is refused
    // as not-applicable. What matters is that it is refused: a variant id from
    // another item must never price as a zero delta.
    expect(result).toEqual({ ok: false, reason: 'variant_not_applicable' });
  });

  it('supplying a variant for an item that has none is refused', () => {
    const plain = emptyCatalogue({ items: [item()] });
    const result = resolveLinePrice(
      { itemId: 'item-1', variantId: 'v-full', quantity: 1 },
      plain,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'variant_not_applicable' });
  });
});

describe('line pricing — modifiers (FR-011, FR-012)', () => {
  const groups: CatalogueModifierGroup[] = [
    { id: 'g-extras', businessId: 'biz-1', name: 'Extras', minSelect: 0, maxSelect: 2, isRequired: false },
    { id: 'g-spice', businessId: 'biz-1', name: 'Spice', minSelect: 1, maxSelect: 1, isRequired: true },
  ];
  const modifiers: CatalogueModifier[] = [
    { id: 'm-plantain', groupId: 'g-extras', name: 'Extra plantain', priceDeltaKobo: 50_000, isActive: true },
    { id: 'm-egg', groupId: 'g-extras', name: 'Fried egg', priceDeltaKobo: 30_000, isActive: true },
    { id: 'm-chicken', groupId: 'g-extras', name: 'Chicken', priceDeltaKobo: 80_000, isActive: true },
    { id: 'm-mild', groupId: 'g-spice', name: 'Mild', priceDeltaKobo: 0, isActive: true },
    { id: 'm-hot', groupId: 'g-spice', name: 'Hot', priceDeltaKobo: 0, isActive: true },
    { id: 'm-off', groupId: 'g-extras', name: 'Discontinued', priceDeltaKobo: 10_000, isActive: false },
  ];
  const catalogue = emptyCatalogue({
    items: [item()],
    modifierGroups: groups,
    modifiers,
    itemModifierGroupIds: { 'item-1': ['g-extras', 'g-spice'] },
  });
  const alwaysAvailable = () => ({ available: true, priceKobo: 500_000 }) as const;

  it('modifier deltas add to the unit price', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-plantain', 'm-hot'], quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result.ok && result.unitPriceKobo).toBe(550_000);
  });

  it('modifiers multiply with quantity, not after it', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-plantain', 'm-hot'], quantity: 3 },
      catalogue,
      alwaysAvailable,
    );
    // (500,000 + 50,000) × 3, not 500,000×3 + 50,000
    expect(result.ok && result.lineTotalKobo).toBe(1_650_000);
  });

  it('a required group that is skipped is refused server-side', () => {
    // The browser greys this out, but a direct request must also fail.
    const result = resolveLinePrice({ itemId: 'item-1', quantity: 1 }, catalogue, alwaysAvailable);
    expect(result).toEqual({ ok: false, reason: 'required_group_unmet:g-spice' });
  });

  it('exceeding a group maximum is refused', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-plantain', 'm-egg', 'm-chicken', 'm-hot'], quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'group_max_exceeded:g-extras' });
  });

  it('the same modifier sent twice does not double the charge', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-plantain', 'm-plantain', 'm-hot'], quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result.ok && result.unitPriceKobo).toBe(550_000);
    expect(result.ok && result.modifierIds).toEqual(['m-plantain', 'm-hot']);
  });

  it('a modifier from a group not attached to this item is refused', () => {
    const detached = emptyCatalogue({
      items: [item()],
      modifierGroups: groups,
      modifiers,
      itemModifierGroupIds: { 'item-1': ['g-spice'] },
    });
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-plantain', 'm-hot'], quantity: 1 },
      detached,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'modifier_not_on_item' });
  });

  it('an inactive modifier is refused', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-off', 'm-hot'], quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'modifier_inactive' });
  });

  it('an unknown modifier id is refused', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-ghost', 'm-hot'], quantity: 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'unknown_modifier' });
  });
});

describe('line pricing — quantity and refusals', () => {
  const catalogue = emptyCatalogue({ items: [item()] });
  const alwaysAvailable = () => ({ available: true, priceKobo: 500_000 }) as const;

  it('quantity must be a positive integer', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) {
      const result = resolveLinePrice({ itemId: 'item-1', quantity }, catalogue, alwaysAvailable);
      expect(result, String(quantity)).toEqual({ ok: false, reason: 'invalid_quantity' });
    }
  });

  it('quantity is bounded, so a total cannot overflow downstream', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', quantity: MAX_LINE_QUANTITY + 1 },
      catalogue,
      alwaysAvailable,
    );
    expect(result).toEqual({ ok: false, reason: 'quantity_too_large' });
  });

  it('an unavailable item cannot be priced', () => {
    const result = resolveLinePrice({ itemId: 'item-1', quantity: 1 }, catalogue, () => ({
      available: false,
      reason: 'out_of_stock',
    }));
    expect(result).toEqual({ ok: false, reason: 'out_of_stock' });
  });

  it('FR-014: there is no way to submit a price', () => {
    // The signature has no price field. This test documents the absence rather than
    // a behaviour: a price supplied by the client is structurally impossible.
    const result = resolveLinePrice({ itemId: 'item-1', quantity: 1 }, catalogue, alwaysAvailable);
    expect(result.ok && result.unitPriceKobo).toBe(500_000);
  });
});

describe('line pricing — modifier quantities (client request 2026-12-13)', () => {
  const group: CatalogueModifierGroup = {
    id: 'g-extras',
    businessId: 'biz-1',
    name: 'Make it a feast',
    minSelect: 0,
    maxSelect: 0,
    isRequired: false,
  };

  const modifiers: CatalogueModifier[] = [
    { id: 'm-beef', groupId: 'g-extras', name: 'Extra Beef', priceDeltaKobo: 150_000, isActive: true, maxQuantity: 0 },
    { id: 'm-dodo', groupId: 'g-extras', name: 'Dodo', priceDeltaKobo: 50_000, isActive: true, maxQuantity: 0 },
    { id: 'm-off', groupId: 'g-extras', name: 'Turkey', priceDeltaKobo: 200_000, isActive: false, maxQuantity: 0 },
    { id: 'm-capped', groupId: 'g-extras', name: 'Limited', priceDeltaKobo: 10_000, isActive: true, maxQuantity: 2 },
  ];

  const catalogue = emptyCatalogue({
    items: [item()],
    modifierGroups: [group],
    modifiers,
    itemModifierGroupIds: { 'item-1': ['g-extras'] },
  });

  const available = () => ({ available: true, priceKobo: 500_000 }) as const;

  it('a quantity of 0 means unlimited: three extra beef is allowed', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-beef'], modifierQuantities: { 'm-beef': 3 }, quantity: 1 },
      catalogue,
      available,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 500,000 + (150,000 × 3)
    expect(result.unitPriceKobo).toBe(950_000);
    expect(result.modifierQuantities).toEqual({ 'm-beef': 3 });
  });

  it('a large quantity is allowed when the option is unlimited', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-beef'], modifierQuantities: { 'm-beef': 10 }, quantity: 1 },
      catalogue,
      available,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unitPriceKobo).toBe(500_000 + 150_000 * 10);
  });

  it('several extras with different quantities multiply correctly', () => {
    const result = resolveLinePrice(
      {
        itemId: 'item-1',
        modifierIds: ['m-beef', 'm-dodo'],
        modifierQuantities: { 'm-beef': 2, 'm-dodo': 4 },
        quantity: 1,
      },
      catalogue,
      available,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 500,000 + 300,000 + 200,000
    expect(result.unitPriceKobo).toBe(1_000_000);
  });

  it('an owner-set cap is still enforced', () => {
    // The client asked for no limits by default, but a business may set one deliberately.
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-capped'], modifierQuantities: { 'm-capped': 3 }, quantity: 1 },
      catalogue,
      available,
    );
    expect(result).toEqual({ ok: false, reason: 'modifier_quantity_exceeded:m-capped' });
  });

  it('an owner-set cap allows exactly that many', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-capped'], modifierQuantities: { 'm-capped': 2 }, quantity: 1 },
      catalogue,
      available,
    );
    expect(result.ok).toBe(true);
  });

  it('a switched-off extra cannot be ordered even if a stale page sends it', () => {
    /*
     * The client asked for unavailable extras to disappear from the menu. Hiding them is
     * the courtesy; this refusal is the guarantee — an old tab or a crafted request must
     * not be able to order something the kitchen has run out of.
     */
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-off'], modifierQuantities: { 'm-off': 1 }, quantity: 1 },
      catalogue,
      available,
    );
    expect(result).toEqual({ ok: false, reason: 'modifier_inactive' });
  });

  it('a fractional or negative quantity is refused', () => {
    for (const bad of [0, -1, 1.5]) {
      const result = resolveLinePrice(
        { itemId: 'item-1', modifierIds: ['m-beef'], modifierQuantities: { 'm-beef': bad }, quantity: 1 },
        catalogue,
        available,
      );
      expect(result.ok, String(bad)).toBe(false);
    }
  });

  it('omitting the quantity map counts each chosen extra once', () => {
    const result = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-beef'], quantity: 1 },
      catalogue,
      available,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unitPriceKobo).toBe(650_000);
    expect(result.modifierQuantities).toEqual({ 'm-beef': 1 });
  });

  it('quantity does not defeat the distinct-option cap', () => {
    /*
     * `maxSelect` caps how many *different* extras may be combined. Two extra beef is one
     * choice, not two — so a quantity of 2 must not count against a maxSelect of 1.
     */
    const limited = emptyCatalogue({
      items: [item()],
      modifierGroups: [{ ...group, maxSelect: 1 }],
      modifiers,
      itemModifierGroupIds: { 'item-1': ['g-extras'] },
    });

    const allowed = resolveLinePrice(
      { itemId: 'item-1', modifierIds: ['m-beef'], modifierQuantities: { 'm-beef': 5 }, quantity: 1 },
      limited,
      available,
    );
    expect(allowed.ok, 'two of one option is still one distinct choice').toBe(true);

    const refused = resolveLinePrice(
      {
        itemId: 'item-1',
        modifierIds: ['m-beef', 'm-dodo'],
        modifierQuantities: { 'm-beef': 1, 'm-dodo': 1 },
        quantity: 1,
      },
      limited,
      available,
    );
    expect(refused.ok).toBe(false);
  });
});

describe('low stock alerts (FR-048)', () => {
  it('crossing the threshold raises an alert once', () => {
    const now = '2026-12-12T10:00:00.000Z';
    // Stock went from 4 to 3, threshold is 3.
    expect(
      nextAlertMarker({ stockQty: 3, lowStockAlertedAt: null }, { isStockTracked: true, lowStockThreshold: 3 }, now),
    ).toBe(now);
  });

  it('staying below the threshold does not raise a second alert', () => {
    expect(
      nextAlertMarker(
        { stockQty: 2, lowStockAlertedAt: '2026-12-12T10:00:00.000Z' },
        { isStockTracked: true, lowStockThreshold: 3 },
        '2026-12-12T11:00:00.000Z',
      ),
    ).toBeUndefined();
  });

  it('replenishing above the threshold clears the marker', () => {
    expect(
      nextAlertMarker(
        { stockQty: 20, lowStockAlertedAt: '2026-12-12T10:00:00.000Z' },
        { isStockTracked: true, lowStockThreshold: 3 },
        '2026-12-12T11:00:00.000Z',
      ),
    ).toBeNull();
  });

  it('an untracked item never alerts', () => {
    expect(
      nextAlertMarker({ stockQty: 0, lowStockAlertedAt: null }, { isStockTracked: false, lowStockThreshold: 3 }, 'now'),
    ).toBeUndefined();
  });

  it('a threshold of zero means no alerting configured', () => {
    expect(
      nextAlertMarker({ stockQty: 0, lowStockAlertedAt: null }, { isStockTracked: true, lowStockThreshold: 0 }, 'now'),
    ).toBeUndefined();
  });

  it('shouldRaiseLowStockAlert agrees with the marker logic', () => {
    expect(
      shouldRaiseLowStockAlert({
        isStockTracked: true,
        stockQty: 1,
        lowStockThreshold: 3,
        lowStockAlertedAt: null,
      }),
    ).toBe(true);
    expect(
      shouldRaiseLowStockAlert({
        isStockTracked: true,
        stockQty: 1,
        lowStockThreshold: 3,
        lowStockAlertedAt: '2026-12-12T10:00:00.000Z',
      }),
    ).toBe(false);
  });
});

describe('charges — tax and service charge order', () => {
  it('no charges configured means the total is the subtotal', () => {
    const result = computeCharges({ subtotalKobo: 500_000 });
    expect(result.totalKobo).toBe(500_000);
    expect(result.taxKobo).toBe(0);
    expect(result.serviceChargeKobo).toBe(0);
  });

  it('service charge is applied to the discounted subtotal', () => {
    // ₦5,000 − ₦1,000 discount = ₦4,000; 10% service = ₦400.
    const result = computeCharges({
      subtotalKobo: 500_000,
      discountKobo: 100_000,
      serviceChargeBps: 1000,
    });
    expect(result.serviceChargeKobo).toBe(40_000);
    expect(result.totalKobo).toBe(440_000);
  });

  it('tax is applied to subtotal plus service charge, not to the subtotal alone', () => {
    // ₦4,000 goods + ₦400 service = ₦4,400; 7.5% VAT = ₦330.
    const result = computeCharges({
      subtotalKobo: 500_000,
      discountKobo: 100_000,
      serviceChargeBps: 1000,
      taxBps: 750,
    });
    expect(result.taxKobo).toBe(33_000);
    expect(result.totalKobo).toBe(473_000);
  });

  it('commissionable value excludes tax and service charge', () => {
    const result = computeCharges({
      subtotalKobo: 500_000,
      serviceChargeBps: 1000,
      taxBps: 750,
    });
    // Commission is on goods only — charging commission on tax would be taking a cut
    // of money that belongs to the government.
    expect(result.commissionableKobo).toBe(500_000);
  });

  it('a discount larger than the subtotal is refused, not clamped', () => {
    // Clamping would quietly give away the order; an error surfaces the bug.
    expect(() =>
      computeCharges({ subtotalKobo: 100_000, discountKobo: 200_000 }),
    ).toThrow(/cannot exceed/);
  });

  it('every component is an integer number of kobo', () => {
    const result = computeCharges({
      subtotalKobo: 333_333,
      serviceChargeBps: 733,
      taxBps: 750,
    });
    for (const value of Object.values(result)) {
      expect(Number.isInteger(value), String(value)).toBe(true);
    }
  });
});

describe('what is absent from the customer menu (FR-010, FR-013, FR-050)', () => {
  it('a hidden item is absent, as FR-010 requires', () => {
    expect(isAbsentFromCustomerMenu('hidden')).toBe(true);
  });

  it('an item this venue does not offer is absent, as FR-013 requires', () => {
    expect(isAbsentFromCustomerMenu('not_offered_at_venue')).toBe(true);
  });

  it('a sold-out item stays visible as "marked unavailable", not absent', () => {
    // FR-050 says a zero-stock item is "hidden OR marked sold out"; FR-048 says it
    // "is marked unavailable". So it stays listed and labelled.
    expect(isAbsentFromCustomerMenu('out_of_stock')).toBe(false);
  });

  it('the other reasons stay visible', () => {
    expect(isAbsentFromCustomerMenu('inactive_category')).toBe(false);
    expect(isAbsentFromCustomerMenu('archived')).toBe(false);
    expect(isAbsentFromCustomerMenu('not_found')).toBe(false);
  });
});
