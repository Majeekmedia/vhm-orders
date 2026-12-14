/**
 * FR-023 — a staff order and a guest order must cost the same.
 *
 * ## Why this test exists
 *
 * The two channels have different entry points (`placeOrder` for a guest with a QR token,
 * `placeStaffOrder` for a waiter with a console session) but share one write path. That
 * sharing is the guarantee, and this test is what stops someone helpfully "simplifying" the
 * staff path into its own copy later.
 *
 * The failure this prevents is quiet and expensive: a waiter quotes one number, the guest's
 * own phone shows another, and neither is obviously wrong until someone complains.
 *
 * ## What it does not test
 *
 * The database round trip. That is covered live in `tests/db/ordering-loop.test.ts`, which
 * places real orders through both channels. This file tests the arithmetic contract, which
 * is the part that must hold before any I/O happens.
 */

import { describe, expect, it } from 'vitest';
import { priceBasket, type OrderCatalogue } from '@/lib/orders';
import { computeCommission } from '@/lib/money';

/**
 * A small catalogue with a variant, a required group and an unlimited extra — the three
 * shapes that make pricing non-trivial.
 */
const CATALOGUE: OrderCatalogue = {
  items: [
    {
      id: 'item-jollof',
      businessId: 'biz-1',
      categoryId: 'cat-1',
      name: 'Jollof Rice',
      basePriceKobo: 500_000,
      status: 'active',
      isStockTracked: false,
      stockQty: 0,
      lowStockThreshold: 0,
    },
    {
      id: 'item-chapman',
      businessId: 'biz-1',
      categoryId: 'cat-2',
      name: 'Chapman',
      basePriceKobo: 250_000,
      status: 'active',
      isStockTracked: false,
      stockQty: 0,
      lowStockThreshold: 0,
    },
  ],
  variants: [
    {
      id: 'var-large',
      itemId: 'item-jollof',
      name: 'Large',
      priceDeltaKobo: 100_000,
      isDefault: false,
      sortOrder: 1,
    },
  ],
  modifierGroups: [
    {
      id: 'grp-feast',
      businessId: 'biz-1',
      name: 'Make it a feast',
      minSelect: 0,
      maxSelect: 5,
      isRequired: false,
    },
  ],
  modifiers: [
    {
      id: 'mod-beef',
      groupId: 'grp-feast',
      name: 'Extra beef',
      priceDeltaKobo: 120_000,
      isActive: true,
      // 0 = unlimited, the default since the extras were made quantity-capable (FR-011).
      maxQuantity: 0,
    },
  ],
  itemModifierGroupIds: { 'item-jollof': ['grp-feast'] },
  overrides: [],
  categoryStatusByItem: { 'item-jollof': 'active', 'item-chapman': 'active' },
};

const CHARGES = { serviceChargeBps: 0, taxBps: 0, serviceFeeKobo: 5_000 };

/** The basket both channels are given. */
const LINES = [
  { itemId: 'item-jollof', variantId: 'var-large', modifierIds: ['mod-beef'], quantities: { 'mod-beef': 2 }, quantity: 2 },
  { itemId: 'item-chapman', quantity: 1 },
];

function priceAs(channel: 'customer_qr' | 'staff') {
  return priceBasket(
    {
      businessId: 'biz-1',
      venueId: null,
      servicePointId: 'point-1',
      orderSessionId: 'session-1',
      channel,
      lines: LINES,
    },
    CATALOGUE,
    CHARGES,
  );
}

describe('FR-023 — staff and guest pricing are identical', () => {
  it('both channels accept the basket', () => {
    const asGuest = priceAs('customer_qr');
    const asStaff = priceAs('staff');

    expect(asGuest.ok, asGuest.ok ? '' : asGuest.errors.join(' ')).toBe(true);
    expect(asStaff.ok, asStaff.ok ? '' : asStaff.errors.join(' ')).toBe(true);
  });

  it('every money field matches to the kobo', () => {
    const asGuest = priceAs('customer_qr');
    const asStaff = priceAs('staff');
    if (!asGuest.ok || !asStaff.ok) throw new Error('pricing failed');

    /*
     * Field by field rather than comparing objects, so a failure names the field that
     * differs instead of dumping two identical-looking objects.
     */
    expect(asStaff.subtotalKobo).toBe(asGuest.subtotalKobo);
    expect(asStaff.discountKobo).toBe(asGuest.discountKobo);
    expect(asStaff.taxKobo).toBe(asGuest.taxKobo);
    expect(asStaff.serviceChargeKobo).toBe(asGuest.serviceChargeKobo);
    expect(asStaff.serviceFeeKobo).toBe(asGuest.serviceFeeKobo);
    expect(asStaff.totalKobo).toBe(asGuest.totalKobo);
    expect(asStaff.commissionableKobo).toBe(asGuest.commissionableKobo);
  });

  it('the worked example is right — ₦19,150 for the basket', () => {
    const priced = priceAs('staff');
    if (!priced.ok) throw new Error(priced.errors.join(' '));

    /*
     * Jollof ₦5,000 + Large ₦1,000 + 2 × Extra beef ₦1,200 = ₦8,400 per portion.
     * × 2 = ₦16,800. Plus Chapman ₦2,500 = ₦19,300 goods.
     * Plus the ₦50 platform fee = ₦19,350.
     */
    expect(priced.subtotalKobo).toBe(1_930_000);
    expect(priced.serviceFeeKobo).toBe(5_000);
    expect(priced.totalKobo).toBe(1_935_000);
  });

  it('commission is charged on goods only, on both channels', () => {
    const asGuest = priceAs('customer_qr');
    const asStaff = priceAs('staff');
    if (!asGuest.ok || !asStaff.ok) throw new Error('pricing failed');

    // Not on the service fee.
    expect(asStaff.commissionableKobo).toBe(asStaff.subtotalKobo);
    expect(asGuest.commissionableKobo).toBe(asGuest.subtotalKobo);

    /*
     * And the commission itself is the same number whichever channel placed it. `online`
     * is used deliberately: a cash order earns zero regardless of the amount, so passing
     * `cash` here would make the comparison pass for the wrong reason.
     */
    const staffCommission = computeCommission({
      commissionableKobo: asStaff.commissionableKobo,
      paymentMethod: 'online',
    });
    const guestCommission = computeCommission({
      commissionableKobo: asGuest.commissionableKobo,
      paymentMethod: 'online',
    });

    expect(staffCommission).toBe(guestCommission);
    // Sanity: the number is a real one, not two zeroes agreeing.
    expect(staffCommission).toBeGreaterThan(0);
  });

  it('the service fee is charged once per order, not once per line', () => {
    const priced = priceAs('staff');
    if (!priced.ok) throw new Error(priced.errors.join(' '));

    // Three units across two lines, one fee.
    expect(priced.serviceFeeKobo).toBe(5_000);
  });
});
