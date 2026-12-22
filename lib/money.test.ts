import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMMISSION,
  DEFAULT_SERVICE_FEE,
  KOBO_PER_NAIRA,
  assertKobo,
  buildOrderBreakdown,
  computeCommission,
  computeGatewayFee,
  computePlatformMargin,
  computeReserve,
  formatNaira,
  sumLineTotals,
  type Kobo,
} from './money';

/** Convenience: naira as an integer kobo amount. */
const naira = (amount: number): Kobo => {
  if (!Number.isInteger(amount)) throw new RangeError('test helper expects whole naira');
  return amount * KOBO_PER_NAIRA;
};

describe('assertKobo', () => {
  it('accepts a non-negative integer', () => {
    expect(assertKobo(0)).toBe(0);
    expect(assertKobo(150_000)).toBe(150_000);
  });

  it('rejects a fractional kobo, because that means money was divided', () => {
    expect(() => assertKobo(100.5)).toThrow(/integer number of kobo/);
  });

  it('rejects negative amounts', () => {
    expect(() => assertKobo(-1)).toThrow(/must not be negative/);
  });

  it('rejects NaN and Infinity', () => {
    expect(() => assertKobo(Number.NaN)).toThrow(/finite number/);
    expect(() => assertKobo(Number.POSITIVE_INFINITY)).toThrow(/finite number/);
  });

  it('rejects a value beyond the safe integer range', () => {
    expect(() => assertKobo(Number.MAX_SAFE_INTEGER + 2)).toThrow(/safe integer/);
  });
});

describe('formatNaira', () => {
  it('formats whole naira with grouping and two decimals', () => {
    expect(formatNaira(naira(1_500))).toBe('₦1,500.00');
  });

  it('formats kobo below one naira', () => {
    expect(formatNaira(50)).toBe('₦0.50');
  });

  it('pads the kobo part', () => {
    expect(formatNaira(10_005)).toBe('₦100.05');
  });

  it('is locale-independent', () => {
    expect(formatNaira(naira(1_234_567), { symbol: false })).toBe('1,234,567.00');
  });

  it('formats zero', () => {
    expect(formatNaira(0)).toBe('₦0.00');
  });
});

describe('sumLineTotals', () => {
  it('sums quantity times unit price exactly', () => {
    const lines = [
      { unitPriceKobo: naira(2_000), qty: 3 },
      { unitPriceKobo: naira(500), qty: 2 },
    ];
    expect(sumLineTotals(lines)).toBe(naira(7_000));
  });

  it('returns zero for an empty order', () => {
    expect(sumLineTotals([])).toBe(0);
  });

  it('rejects a fractional quantity', () => {
    expect(() => sumLineTotals([{ unitPriceKobo: 100, qty: 1.5 }])).toThrow(/qty/);
  });

  it('does not lose precision across many identical cheap lines', () => {
    // The classic float trap: 0.1 + 0.2 !== 0.3. In kobo this must be exact.
    const lines = Array.from({ length: 1_000 }, () => ({ unitPriceKobo: 10, qty: 1 }));
    expect(sumLineTotals(lines)).toBe(10_000);
  });
});

describe('computeCommission — flat 2.5%, capped ₦5,000 (client decision 2026-12-22)', () => {
  it('charges 2.5% on a ₦10,000 online order', () => {
    expect(computeCommission({ commissionableKobo: naira(10_000), paymentMethod: 'online' })).toBe(
      naira(250),
    );
  });

  it('charges nothing on a cash order, whatever the value', () => {
    expect(computeCommission({ commissionableKobo: naira(10_000), paymentMethod: 'cash' })).toBe(0);
    expect(computeCommission({ commissionableKobo: naira(500_000), paymentMethod: 'cash' })).toBe(0);
  });

  it('charges nothing on a zero-value order', () => {
    expect(computeCommission({ commissionableKobo: 0, paymentMethod: 'online' })).toBe(0);
  });

  it('charges a flat 2.5% — the same rate at every order value below the cap', () => {
    // ₦20,000 => ₦500; ₦30,000 => ₦750; ₦100,000 => ₦2,500.
    expect(computeCommission({ commissionableKobo: naira(20_000), paymentMethod: 'online' })).toBe(
      naira(500),
    );
    expect(computeCommission({ commissionableKobo: naira(30_000), paymentMethod: 'online' })).toBe(
      naira(750),
    );
    expect(computeCommission({ commissionableKobo: naira(100_000), paymentMethod: 'online' })).toBe(
      naira(2_500),
    );
  });

  it('never decreases as the order value increases', () => {
    let previous = 0;
    for (let value = 0; value <= 200_000; value += 500) {
      const commission = computeCommission({
        commissionableKobo: naira(value),
        paymentMethod: 'online',
      });
      expect(commission).toBeGreaterThanOrEqual(previous);
      previous = commission;
    }
  });

  it('caps at ₦5,000 on a large order (cap binds at ₦200,000)', () => {
    // ₦200,000 => 2.5% = ₦5,000 exactly (the cap).
    expect(computeCommission({ commissionableKobo: naira(200_000), paymentMethod: 'online' })).toBe(
      naira(5_000),
    );
    // ₦500,000 => 2.5% = ₦12,500, capped to ₦5,000.
    expect(computeCommission({ commissionableKobo: naira(500_000), paymentMethod: 'online' })).toBe(
      naira(5_000),
    );
    expect(computeCommission({ commissionableKobo: naira(1_000_000), paymentMethod: 'online' })).toBe(
      naira(5_000),
    );
  });

  it('rounds half-up to the nearest kobo without floating point drift', () => {
    // 2.5% of 1 kobo = 0.025 kobo -> rounds to 0.
    expect(computeCommission({ commissionableKobo: 1, paymentMethod: 'online' })).toBe(0);
    // 2.5% of 20 kobo = 0.5 kobo -> rounds half-up to 1.
    expect(computeCommission({ commissionableKobo: 20, paymentMethod: 'online' })).toBe(1);
    // 2.5% of 60 kobo = 1.5 kobo -> rounds half-up to 2.
    expect(computeCommission({ commissionableKobo: 60, paymentMethod: 'online' })).toBe(2);
  });

  it('honours a per-business override', () => {
    const commission = computeCommission({
      commissionableKobo: naira(10_000),
      paymentMethod: 'online',
      schedule: { ...DEFAULT_COMMISSION, firstRateBps: 1_000 }, // 10%
    });
    expect(commission).toBe(naira(1_000));
  });

  it('always returns an integer', () => {
    for (let value = 0; value <= 50_000; value += 7) {
      const commission = computeCommission({
        commissionableKobo: naira(value),
        paymentMethod: 'online',
      });
      expect(Number.isInteger(commission)).toBe(true);
    }
  });

  it('the documented example: ₦2,000 order earns ₦50 commission', () => {
    // 2.5% of ₦2,000 = ₦50, less than a typical Paystack charge — why the payer fee exists.
    expect(computeCommission({ commissionableKobo: naira(2_000), paymentMethod: 'online' })).toBe(
      naira(50),
    );
  });
});

describe('buildOrderBreakdown', () => {
  it('sums a plain order with no extras', () => {
    const breakdown = buildOrderBreakdown({ subtotalKobo: naira(5_000) });
    expect(breakdown.totalKobo).toBe(naira(5_000));
    expect(breakdown.commissionableKobo).toBe(naira(5_000));
  });

  it('applies a discount before tax is added', () => {
    const breakdown = buildOrderBreakdown({
      subtotalKobo: naira(10_000),
      discountKobo: naira(2_000),
      taxKobo: naira(600), // 7.5% of the discounted 8,000
    });
    expect(breakdown.netSubtotalKobo).toBe(naira(8_000));
    expect(breakdown.totalKobo).toBe(naira(8_600));
  });

  it('excludes tax, service charge, service fee and delivery from the commission base', () => {
    const breakdown = buildOrderBreakdown({
      subtotalKobo: naira(10_000),
      taxKobo: naira(750),
      serviceChargeKobo: naira(500),
      serviceFeeKobo: DEFAULT_SERVICE_FEE,
      deliveryFeeKobo: naira(1_000),
    });
    // Only the goods value is commissionable — not tax the business owes the
    // government, and not our own service fee.
    expect(breakdown.commissionableKobo).toBe(naira(10_000));
    expect(breakdown.totalKobo).toBe(
      naira(10_000) + naira(750) + naira(500) + DEFAULT_SERVICE_FEE + naira(1_000),
    );
  });

  it('rejects a discount larger than the subtotal', () => {
    expect(() =>
      buildOrderBreakdown({ subtotalKobo: naira(1_000), discountKobo: naira(1_500) }),
    ).toThrow(/must not exceed/);
  });

  it('cannot be made to pay a customer by a crafted discount', () => {
    expect(() =>
      buildOrderBreakdown({ subtotalKobo: naira(100), discountKobo: naira(10_000) }),
    ).toThrow();
  });

  it('keeps a fully discounted order at zero total', () => {
    const breakdown = buildOrderBreakdown({
      subtotalKobo: naira(5_000),
      discountKobo: naira(5_000),
    });
    expect(breakdown.netSubtotalKobo).toBe(0);
    expect(breakdown.totalKobo).toBe(0);
    expect(breakdown.commissionableKobo).toBe(0);
  });

  it('always produces integer kobo in every field', () => {
    const breakdown = buildOrderBreakdown({
      subtotalKobo: 333,
      discountKobo: 11,
      taxKobo: 7,
      serviceChargeKobo: 5,
      serviceFeeKobo: DEFAULT_SERVICE_FEE,
      deliveryFeeKobo: 3,
    });
    for (const value of Object.values(breakdown)) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });
});

describe('computeReserve — reserve disabled by default (client decision 2026-12-22)', () => {
  it('holds nothing by default (reserve is off)', () => {
    expect(computeReserve(naira(10_000))).toBe(0);
    expect(computeReserve(naira(1_000_000))).toBe(0);
  });

  it('returns zero for a zero payment', () => {
    expect(computeReserve(0)).toBe(0);
  });

  it('still honours an explicit reserve rate for a business that opts in', () => {
    expect(computeReserve(naira(10_000), 500)).toBe(naira(500)); // 5% when asked
    expect(computeReserve(naira(10_000), 1_000)).toBe(naira(1_000));
  });
});

describe('computeGatewayFee', () => {
  it('charges 1.5% plus ₦100 under the cap', () => {
    // ₦10,000 => 1.5% = ₦150, + ₦100 = ₦250
    expect(computeGatewayFee(naira(10_000))).toBe(naira(250));
  });

  it('caps at ₦2,000 on a large payment', () => {
    // ₦500,000 => 1.5% = ₦7,500, + ₦100, capped to ₦2,000
    expect(computeGatewayFee(naira(500_000))).toBe(naira(2_000));
  });

  it('returns zero for a zero payment', () => {
    expect(computeGatewayFee(0)).toBe(0);
  });

  it('rounds to whole kobo', () => {
    expect(Number.isInteger(computeGatewayFee(naira(1_234)))).toBe(true);
  });
});

describe('computePlatformMargin — VHM bears the gateway fee (FR-031)', () => {
  it('is profitable on a ₦10,000 order with a service fee', () => {
    // commission 2.5% = ₦250 + service fee ₦50 − gateway ₦250 = ₦50
    const margin = computePlatformMargin({
      commissionKobo: computeCommission({
        commissionableKobo: naira(10_000),
        paymentMethod: 'online',
      }),
      serviceFeeKobo: DEFAULT_SERVICE_FEE,
      paidKobo: naira(10_000),
    });
    expect(margin.gatewayFeeKobo).toBe(naira(250));
    expect(margin.netMarginKobo).toBe(naira(50));
  });

  it('is NEGATIVE on a small order — the loss is real and must be visible', () => {
    // ₦2,000 => commission 2.5% (₦50) + service fee ₦50 = ₦100 revenue
    //         => gateway 1.5% (₦30) + ₦100 = ₦130 -> a ₦30 loss.
    const margin = computePlatformMargin({
      commissionKobo: computeCommission({
        commissionableKobo: naira(2_000),
        paymentMethod: 'online',
      }),
      serviceFeeKobo: DEFAULT_SERVICE_FEE,
      paidKobo: naira(2_000),
    });
    expect(margin.gatewayFeeKobo).toBe(naira(130));
    expect(margin.netMarginKobo).toBe(-naira(30));
  });

  it('documents the exact order value where the platform stops losing money', () => {
    // With a ₦50 service fee and 2.5% commission, revenue = 0.025x + ₦50.
    // Gateway cost = 0.015x + ₦100. Break-even: 0.025x + 50 = 0.015x + 100
    //                                           => 0.01x = 50 => x = ₦5,000
    // Below that the platform subsidises the order. This test pins the number so
    // a future change to either rate has to confront it.
    const marginAt = (nairaValue: number) =>
      computePlatformMargin({
        commissionKobo: computeCommission({
          commissionableKobo: naira(nairaValue),
          paymentMethod: 'online',
        }),
        serviceFeeKobo: DEFAULT_SERVICE_FEE,
        paidKobo: naira(nairaValue),
      }).netMarginKobo;

    // Loses money on a small order...
    expect(marginAt(100)).toBeLessThan(0);
    expect(marginAt(1_000)).toBeLessThan(0);
    expect(marginAt(4_999)).toBeLessThan(0);
    // ...and is profitable at ₦5,000 and above (₦5,000 => ₦125 + ₦50 − ₦175 = 0).
    expect(marginAt(5_000)).toBeGreaterThanOrEqual(0);
    expect(marginAt(10_000)).toBeGreaterThan(0);

    // Find the first profitable value and assert it matches the algebra.
    let firstProfit: number | null = null;
    for (let value = 1; value <= 10_000; value += 1) {
      if (marginAt(value) >= 0) {
        firstProfit = value;
        break;
      }
    }
    expect(firstProfit).not.toBeNull();
    expect(firstProfit).toBeGreaterThanOrEqual(4_999);
    expect(firstProfit).toBeLessThanOrEqual(5_001);
  });

  it('shows that removing the service fee makes the loss much worse', () => {
    const withFee = computePlatformMargin({
      commissionKobo: computeCommission({
        commissionableKobo: naira(2_000),
        paymentMethod: 'online',
      }),
      serviceFeeKobo: DEFAULT_SERVICE_FEE,
      paidKobo: naira(2_000),
    });
    const withoutFee = computePlatformMargin({
      commissionKobo: computeCommission({
        commissionableKobo: naira(2_000),
        paymentMethod: 'online',
      }),
      serviceFeeKobo: 0,
      paidKobo: naira(2_000),
    });

    expect(withFee.netMarginKobo).toBe(-naira(30));
    // Without the ₦50, a ₦2,000 order LOSES ₦80 (₦50 commission − ₦130 gateway).
    expect(withoutFee.netMarginKobo).toBe(-naira(80));
  });
});
