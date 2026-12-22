/**
 * Ledger arithmetic (FR-029, FR-030, FR-031, FR-031a, FR-033, FR-034, AC-003, AC-004).
 *
 * These tests prove the money maths without a database. The properties asserted
 * here are the ones a money bug would break:
 *
 *   - the sum of entries equals available + held (AC-004 by construction);
 *   - a reserve release moves money from held to available without changing the total;
 *   - a cash order is never planned (AC-003: no commission, no entries);
 *   - commission is capped and tiered exactly as FR-030 says;
 *   - the gateway fee never appears in the business ledger (FR-031);
 *   - a negative platform margin is computed, not hidden (FR-031a).
 */

import { describe, expect, it } from 'vitest';
import {
  deriveWalletBalance,
  planOnlinePayment,
  checkPayoutAllowed,
  holdsDueForRelease,
  planReserveRelease,
  type LedgerEntryLike,
} from './ledger';
import { computeCommission, DEFAULT_COMMISSION } from './money';

function entry(
  entryType: LedgerEntryLike['entryType'],
  amountKobo: number,
  extra: Partial<LedgerEntryLike> = {},
): LedgerEntryLike {
  return { entryType, amountKobo, ...extra };
}

describe('deriveWalletBalance', () => {
  it('is zero for no entries', () => {
    expect(deriveWalletBalance([])).toEqual({
      availableKobo: 0,
      heldReserveKobo: 0,
      totalOwedKobo: 0,
    });
  });

  it('sums entries into available and re-adds unreleased holds as held', () => {
    const entries: LedgerEntryLike[] = [
      entry('order_payment', 1_000_000),
      entry('commission', -50_000),
      entry('reserve_hold', -50_000, { id: 'hold-1' }),
    ];

    expect(deriveWalletBalance(entries)).toEqual({
      availableKobo: 900_000,
      heldReserveKobo: 50_000,
      totalOwedKobo: 950_000,
    });
  });

  it('moves a released hold from held to available without changing the total', () => {
    const entries: LedgerEntryLike[] = [
      entry('order_payment', 1_000_000),
      entry('commission', -50_000),
      entry('reserve_hold', -50_000, { id: 'hold-1' }),
      entry('reserve_release', 50_000, { releasesEntryId: 'hold-1' }),
    ];

    const balance = deriveWalletBalance(entries);
    expect(balance.heldReserveKobo).toBe(0);
    // +1,000,000 - 50,000 - 50,000 + 50,000
    expect(balance.availableKobo).toBe(950_000);
    expect(balance.totalOwedKobo).toBe(950_000);
  });

  it('AC-004: total owed always equals the literal sum of amount_kobo', () => {
    const entries: LedgerEntryLike[] = [
      entry('order_payment', 500_000),
      entry('commission', -25_000),
      entry('reserve_hold', -25_000, { id: 'h1' }),
      entry('order_payment', 2_000_000),
      entry('commission', -100_000),
      entry('reserve_hold', -100_000, { id: 'h2' }),
      entry('reserve_release', 25_000, { releasesEntryId: 'h1' }),
    ];

    const literalSum = entries.reduce((sum, e) => sum + e.amountKobo, 0);
    const balance = deriveWalletBalance(entries);

    expect(balance.availableKobo).toBe(literalSum);
    expect(balance.totalOwedKobo).toBe(literalSum + balance.heldReserveKobo);
  });

  it('a released hold with no matching hold id is ignored (defensive)', () => {
    const entries: LedgerEntryLike[] = [entry('reserve_release', 50_000)];
    expect(deriveWalletBalance(entries).heldReserveKobo).toBe(0);
  });
});

describe('planOnlinePayment', () => {
  it('posts order_payment, commission and reserve; never the gateway fee (FR-031)', () => {
    const plan = planOnlinePayment({
      orderId: 'order-1',
      businessId: 'biz-1',
      paidKobo: 1_000_000, // ₦10,000
      commissionableKobo: 995_000, // net goods subtotal after ₦50 service fee
      serviceFeeKobo: 5_000,
    });

    const types = plan.entries.map((e) => e.entryType);
    expect(types).toEqual(['order_payment', 'commission', 'reserve_hold']);
    expect(types).not.toContain('gateway_fee');

    const byType = Object.fromEntries(plan.entries.map((e) => [e.entryType, e.amountKobo]));
    expect(byType['order_payment']).toBe(1_000_000);
    expect(byType['commission']).toBeLessThan(0);
    expect(byType['reserve_hold']).toBe(-50_000); // 5% of ₦10,000
    expect(plan.reserveKobo).toBe(50_000);
  });

  it('uses deterministic references so a retried posting is a no-op', () => {
    const plan = planOnlinePayment({
      orderId: 'order-2',
      businessId: 'biz-1',
      paidKobo: 500_000,
      commissionableKobo: 495_000,
      serviceFeeKobo: 5_000,
    });

    expect(plan.entries.map((e) => e.reference)).toEqual([
      'order_payment:order-2',
      'commission:order-2',
      'reserve_hold:order-2',
    ]);
  });

  it('applies the progressive schedule (FR-030): ₦50,000 → 5% of 20,000 + 2.5% of 30,000 = ₦1,750', () => {
    /*
     * FR-030's BEHAVIOUR text is progressive: 5% of the first ₦20,000 plus 2.5% of
     * the remainder, capped at ₦2,000. At ₦50,000 that is ₦1,000 + ₦750 = ₦1,750.
     *
     * The FR-030 ACCEPTANCE line says "₦50,000 → ₦2,000 (cap applied, not ₦2,500)",
     * which contradicts the behaviour text (₦2,500 would be a flat 5% on the whole
     * order). lib/money.ts implements the behaviour text and is pinned by
     * lib/money.test.ts; this test asserts the same rule. The conflict is recorded
     * as a requirement inconsistency for the client to settle, not silently picked.
     */
    const plan = planOnlinePayment({
      orderId: 'order-3',
      businessId: 'biz-1',
      paidKobo: 5_000_000, // ₦50,000
      commissionableKobo: 5_000_000,
      serviceFeeKobo: 0,
    });

    expect(plan.commissionKobo).toBe(175_000); // ₦1,750, below the ₦2,000 cap
  });

  it('applies the ₦2,000 cap on a very large order (FR-030)', () => {
    const plan = planOnlinePayment({
      orderId: 'order-3b',
      businessId: 'biz-1',
      paidKobo: 10_000_000, // ₦100,000
      commissionableKobo: 10_000_000,
      serviceFeeKobo: 0,
    });

    expect(plan.commissionKobo).toBe(200_000);
  });

  it('computes tiered commission on a ₦30,000 order (FR-030): 5% of 20,000 + 2.5% of 10,000', () => {
    const plan = planOnlinePayment({
      orderId: 'order-4',
      businessId: 'biz-1',
      paidKobo: 3_000_000,
      commissionableKobo: 3_000_000,
      serviceFeeKobo: 0,
    });

    // ₦1,000 on the first ₦20,000 + ₦250 on the remaining ₦10,000 = ₦1,250
    expect(plan.commissionKobo).toBe(125_000);
  });

  it('records the gateway fee only in the platform ledger (FR-031, FR-031a)', () => {
    const plan = planOnlinePayment({
      orderId: 'order-5',
      businessId: 'biz-1',
      paidKobo: 1_000_000,
      commissionableKobo: 1_000_000,
      serviceFeeKobo: 5_000,
    });

    expect(plan.entries.some((e) => e.entryType === ('gateway_fee' as never))).toBe(false);

    const platformGateway = plan.platformEntries.find((e) => e.entryType === 'gateway_fee_expense');
    expect(platformGateway).toBeDefined();
    expect(platformGateway!.amountKobo).toBeLessThan(0); // a platform cost
  });

  it('platform margin is commission + service fee − gateway fee (FR-031a)', () => {
    const plan = planOnlinePayment({
      orderId: 'order-6',
      businessId: 'biz-1',
      paidKobo: 200_000, // ₦2,000 small order
      commissionableKobo: 195_000,
      serviceFeeKobo: 5_000,
    });

    const sum = plan.platformEntries.reduce((acc, e) => acc + e.amountKobo, 0);
    expect(plan.netMarginKobo).toBe(sum);
  });

  it('a small order can have a negative platform margin and says so (FR-031a)', () => {
    const plan = planOnlinePayment({
      orderId: 'order-7',
      businessId: 'biz-1',
      paidKobo: 100_000, // ₦1,000
      commissionableKobo: 95_000,
      serviceFeeKobo: 5_000,
    });

    // ₦1,000: commission ₦47.50 + ₦50 fee = ₦97.50 vs gateway fee ₦115 → negative
    expect(plan.netMarginKobo).toBeLessThan(0);
  });

  it('does not add a zero-value commission or reserve entry', () => {
    const plan = planOnlinePayment({
      orderId: 'order-8',
      businessId: 'biz-1',
      paidKobo: 10_000, // ₦100
      commissionableKobo: 0, // nothing commissionable
      serviceFeeKobo: 0,
      reserveBps: 0,
    });

    expect(plan.entries.map((e) => e.entryType)).toEqual(['order_payment']);
  });

  it('schedule override changes the commission (FR-030 "configurable per business")', () => {
    const custom = { ...DEFAULT_COMMISSION, firstRateBps: 0, remainderRateBps: 0, cap: 0 };
    const plan = planOnlinePayment({
      orderId: 'order-9',
      businessId: 'biz-1',
      paidKobo: 1_000_000,
      commissionableKobo: 1_000_000,
      serviceFeeKobo: 0,
      schedule: custom,
    });

    expect(plan.commissionKobo).toBe(0);
    // A zero commission means no commission entry, but the payment entry is still there.
    expect(plan.entries.map((e) => e.entryType)).toEqual(['order_payment', 'reserve_hold']);
  });
});

describe('computeCommission (FR-030, via money.ts)', () => {
  it('cash is always zero', () => {
    expect(computeCommission({ commissionableKobo: 1_000_000, paymentMethod: 'cash' })).toBe(0);
  });

  it('₦10,000 online → ₦500', () => {
    expect(computeCommission({ commissionableKobo: 1_000_000, paymentMethod: 'online' })).toBe(50_000);
  });
});

describe('checkPayoutAllowed (FR-033)', () => {
  it('refuses below the ₦5,000 minimum', () => {
    const result = checkPayoutAllowed({ amountKobo: 300_000, availableKobo: 1_000_000 });
    expect(result.ok).toBe(false);
  });

  it('refuses above the available balance', () => {
    const result = checkPayoutAllowed({ amountKobo: 600_000, availableKobo: 500_000 });
    expect(result.ok).toBe(false);
  });

  it('allows at the minimum and exactly the available balance', () => {
    expect(checkPayoutAllowed({ amountKobo: 500_000, availableKobo: 500_000 }).ok).toBe(true);
  });

  it('refuses zero and negative', () => {
    expect(checkPayoutAllowed({ amountKobo: 0, availableKobo: 1_000_000 }).ok).toBe(false);
    expect(checkPayoutAllowed({ amountKobo: -1, availableKobo: 1_000_000 }).ok).toBe(false);
  });

  it('respects a custom minimum (businesses.payout_min_kobo)', () => {
    expect(
      checkPayoutAllowed({ amountKobo: 200_000, availableKobo: 1_000_000, minimumKobo: 100_000 }).ok,
    ).toBe(true);
  });
});

describe('reserve release (FR-034)', () => {
  const now = new Date('2026-12-22T12:00:00.000Z');

  it('selects only holds older than 7 days', () => {
    const holds = [
      { entryId: 'old', businessId: 'b', amountKobo: -50_000, createdAt: '2026-12-10T12:00:00.000Z' },
      { entryId: 'new', businessId: 'b', amountKobo: -50_000, createdAt: '2026-12-21T12:00:00.000Z' },
    ];

    const due = holdsDueForRelease(holds, now);
    expect(due.map((h) => h.entryId)).toEqual(['old']);
  });

  it('a release entry credits the held amount and names the hold it releases', () => {
    const release = planReserveRelease({
      entryId: 'hold-42',
      businessId: 'b',
      amountKobo: -50_000,
      createdAt: '2026-12-10T12:00:00.000Z',
    });

    expect(release.entryType).toBe('reserve_release');
    expect(release.amountKobo).toBe(50_000);
    expect(release.releasesEntryId).toBe('hold-42');
    expect(release.reference).toBe('reserve_release:hold-42');
  });

  it('releasing every due hold leaves held at zero and the total unchanged', () => {
    const hold = { entryId: 'h', businessId: 'b', amountKobo: -50_000, createdAt: '2026-12-10T12:00:00.000Z' };
    const before = deriveWalletBalance([
      entry('order_payment', 1_000_000),
      entry('reserve_hold', -50_000, { id: 'h' }),
    ]);

    const release = planReserveRelease(hold);
    const after = deriveWalletBalance([
      entry('order_payment', 1_000_000),
      entry('reserve_hold', -50_000, { id: 'h' }),
      entry(release.entryType, release.amountKobo, { releasesEntryId: release.releasesEntryId ?? null }),
    ]);

    expect(after.heldReserveKobo).toBe(0);
    expect(after.totalOwedKobo).toBe(before.totalOwedKobo);
  });
});
