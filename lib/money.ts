/**
 * Money arithmetic for VHM Orders.
 *
 * Every amount is an integer number of **kobo** (1 naira = 100 kobo).
 * There is no float anywhere in this file and there must never be: a
 * floating-point naira amount cannot represent 0.1 exactly, and totals that
 * disagree with a receipt by one kobo destroy trust in the platform.
 *
 * These functions are pure. They perform no I/O, so they are cheap to test and
 * safe to call from a server component, a server action or a unit test.
 *
 * See requirements.md business rules 2, 3, 4, 5 and FR-030.
 */

/** A whole number of kobo. */
export type Kobo = number;

export const KOBO_PER_NAIRA = 100;

/**
 * Default commission schedule. Overridable per business (FR-061).
 *
 * **Changed 2026-12-22 (client decision):** a single flat rate of **2.5%** capped at
 * **₦5,000** per order. The earlier tiered schedule (5% of the first ₦20,000 + 2.5%
 * above, capped ₦2,000) is replaced.
 *
 * The shape is kept as two tiers so a future tiered schedule needs no code change: with
 * `firstTierLimit` effectively unlimited and both rates at 2.5%, the sum is a flat 2.5%.
 */
export const DEFAULT_COMMISSION = {
  /** Rate applied to the first tier of the commissionable value. */
  firstRateBps: 250,
  /** Commissionable value up to this threshold is charged at `firstRateBps`. */
  firstTierLimit: 2_000_000_000, // effectively no upper tier boundary — flat rate
  /** Rate applied above the first tier — same as the first, so the rate is flat. */
  remainderRateBps: 250,
  /** Absolute cap on commission for one order. */
  cap: 500_000, // ₦5,000
} as const;

/** Default customer service fee. Configurable per business, including to zero. */
export const DEFAULT_SERVICE_FEE: Kobo = 5_000; // ₦50

export interface CommissionSchedule {
  readonly firstRateBps: number;
  readonly firstTierLimit: Kobo;
  readonly remainderRateBps: number;
  readonly cap: Kobo;
}

export interface CommissionInput {
  /** Subtotal after discounts, excluding tax and service charge. */
  readonly commissionableKobo: Kobo;
  /** Whether the order was paid online. Cash earns no commission. */
  readonly paymentMethod: 'online' | 'cash';
  readonly schedule?: CommissionSchedule;
}

export interface OrderBreakdownInput {
  /** Sum of line totals, before discount. */
  readonly subtotalKobo: Kobo;
  readonly discountKobo?: Kobo;
  /** Tax in kobo. Excluded from the commission base. */
  readonly taxKobo?: Kobo;
  /** Service charge in kobo. Excluded from the commission base. */
  readonly serviceChargeKobo?: Kobo;
  /** Customer-facing platform service fee. Excluded from the commission base. */
  readonly serviceFeeKobo?: Kobo;
  /** Delivery fee in kobo. Excluded from the commission base. */
  readonly deliveryFeeKobo?: Kobo;
}

export interface OrderBreakdown {
  readonly subtotalKobo: Kobo;
  readonly discountKobo: Kobo;
  readonly netSubtotalKobo: Kobo;
  readonly taxKobo: Kobo;
  readonly serviceChargeKobo: Kobo;
  readonly serviceFeeKobo: Kobo;
  readonly deliveryFeeKobo: Kobo;
  /** What the customer actually pays. */
  readonly totalKobo: Kobo;
  /** The base commission is computed on: net subtotal only. */
  readonly commissionableKobo: Kobo;
}

/**
 * Assert that a value is a usable kobo amount.
 *
 * Rejects `NaN`, `Infinity`, negative values and non-integers. A fractional
 * kobo means somebody upstream divided money, which is a bug we want to fail
 * loudly rather than silently round.
 */
export function assertKobo(value: number, label = 'amount'): Kobo {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number, received ${String(value)}`);
  }
  if (!Number.isInteger(value)) {
    throw new RangeError(`${label} must be an integer number of kobo, received ${value}`);
  }
  if (value < 0) {
    throw new RangeError(`${label} must not be negative, received ${value}`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} exceeds the safe integer range: ${value}`);
  }
  return value;
}

/** Format kobo as a naira string, e.g. `150000` -> `"₦1,500.00"`. */
export function formatNaira(kobo: Kobo, options: { symbol?: boolean } = {}): string {
  const { symbol = true } = options;
  assertKobo(kobo, 'kobo');
  const nairaPart = Math.floor(kobo / KOBO_PER_NAIRA);
  const remainderPart = kobo % KOBO_PER_NAIRA;
  // Group deterministically rather than relying on a runtime locale, so the
  // output is identical on the server, the client and in tests.
  const grouped = String(nairaPart).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = `${grouped}.${String(remainderPart).padStart(2, '0')}`;
  return symbol ? `₦${body}` : body;
}

/**
 * Apply a basis-point rate to a kobo amount, rounding half-up to the nearest kobo.
 *
 * Basis points are used instead of a float percentage so the rate itself is an
 * integer: 5% is `500` bps, not `0.05`. That removes one more place a float
 * could creep in.
 *
 * The intermediate product is computed with `BigInt` because
 * `amountKobo * bps / 10_000` in floating point can land a hair below an exact
 * integer boundary and round the wrong way. For money, "almost certainly fine"
 * is not good enough.
 *
 * Exported because tax and service charge are also basis-point rates, and a second
 * implementation of this rounding is a second place for it to be wrong.
 */
export function applyBps(amountKobo: Kobo, bps: number): Kobo {
  assertKobo(amountKobo, 'amountKobo');
  if (!Number.isInteger(bps) || bps < 0) {
    throw new RangeError(`bps must be a non-negative integer, received ${bps}`);
  }
  if (bps === 0 || amountKobo === 0) return 0;

  const divisor = 10_000n;
  const product = BigInt(amountKobo) * BigInt(bps);
  const quotient = product / divisor;
  const remainder = product % divisor;
  const rounded = remainder * 2n >= divisor ? quotient + 1n : quotient;

  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(`basis-point application exceeded the safe integer range: ${rounded}`);
  }
  return result;
}

/**
 * Compute VHM commission on an order.
 *
 * Cash orders always earn zero: the platform never touches the money, so taking
 * a cut would be unenforceable and dishonest to report as revenue.
 *
 * **Default rate is a flat 2.5% capped at ₦5,000 per order (client decision
 * 2026-12-22).** The implementation is still two-tier so a future progressive
 * schedule needs no code change: the default sets both tiers to 2.5% with an
 * effectively-unlimited first-tier limit, which sums to a flat 2.5%.
 */
export function computeCommission(input: CommissionInput): Kobo {
  const { commissionableKobo, paymentMethod } = input;
  const schedule = input.schedule ?? DEFAULT_COMMISSION;

  assertKobo(commissionableKobo, 'commissionableKobo');
  assertKobo(schedule.firstTierLimit, 'schedule.firstTierLimit');
  assertKobo(schedule.cap, 'schedule.cap');

  if (paymentMethod === 'cash') return 0;
  if (commissionableKobo === 0) return 0;

  const firstTierPortion = Math.min(commissionableKobo, schedule.firstTierLimit);
  const remainderPortion = Math.max(0, commissionableKobo - schedule.firstTierLimit);

  const firstTierCommission = applyBps(firstTierPortion, schedule.firstRateBps);
  const remainderCommission = applyBps(remainderPortion, schedule.remainderRateBps);

  const total = firstTierCommission + remainderCommission;
  return Math.min(total, schedule.cap);
}

/**
 * Build the full money breakdown for an order.
 *
 * The commissionable base deliberately excludes tax, service charge, the
 * platform service fee and any delivery fee. Charging commission on tax would
 * mean taking a cut of money the business owes the government.
 */
export function buildOrderBreakdown(input: OrderBreakdownInput): OrderBreakdown {
  const subtotalKobo = assertKobo(input.subtotalKobo, 'subtotalKobo');
  const discountKobo = assertKobo(input.discountKobo ?? 0, 'discountKobo');
  const taxKobo = assertKobo(input.taxKobo ?? 0, 'taxKobo');
  const serviceChargeKobo = assertKobo(input.serviceChargeKobo ?? 0, 'serviceChargeKobo');
  const serviceFeeKobo = assertKobo(input.serviceFeeKobo ?? 0, 'serviceFeeKobo');
  const deliveryFeeKobo = assertKobo(input.deliveryFeeKobo ?? 0, 'deliveryFeeKobo');

  if (discountKobo > subtotalKobo) {
    throw new RangeError('discountKobo must not exceed subtotalKobo');
  }

  const netSubtotalKobo = subtotalKobo - discountKobo;
  const totalKobo =
    netSubtotalKobo + taxKobo + serviceChargeKobo + serviceFeeKobo + deliveryFeeKobo;

  return {
    subtotalKobo,
    discountKobo,
    netSubtotalKobo,
    taxKobo,
    serviceChargeKobo,
    serviceFeeKobo,
    deliveryFeeKobo,
    totalKobo: assertKobo(totalKobo, 'totalKobo'),
    // Commission is charged on the discounted goods value only.
    commissionableKobo: netSubtotalKobo,
  };
}

/**
 * Sum line totals in kobo.
 *
 * Written as an explicit loop rather than a multiply-and-sum over floats so a
 * caller cannot accidentally pass a unit price in naira.
 */
export function sumLineTotals(lines: readonly { unitPriceKobo: Kobo; qty: number }[]): Kobo {
  let total = 0;
  for (const [index, line] of lines.entries()) {
    const unitPriceKobo = assertKobo(line.unitPriceKobo, `lines[${index}].unitPriceKobo`);
    if (!Number.isInteger(line.qty) || line.qty < 0) {
      throw new RangeError(`lines[${index}].qty must be a non-negative integer, received ${line.qty}`);
    }
    total += unitPriceKobo * line.qty;
  }
  return assertKobo(total, 'sumLineTotals total');
}

/**
 * Compute the reserve to hold back from an online payment (FR-034).
 *
 * **Reserve disabled 2026-12-22 (client decision):** the default is now **0** — no
 * money is held back. The function and the ledger entries remain so a reserve can be
 * switched on per business later by setting `businesses.reserve_pct_bps` to a
 * non-zero rate; the plan skips the entry when the reserve is zero.
 */
export const DEFAULT_RESERVE_BPS = 0;

export function computeReserve(paidKobo: Kobo, reserveBps = DEFAULT_RESERVE_BPS): Kobo {
  assertKobo(paidKobo, 'paidKobo');
  return applyBps(paidKobo, reserveBps);
}

/**
 * Paystack's Nigerian gateway fee, modelled so platform margin can be measured.
 *
 * Rate: 1.5% plus ₦100, capped at ₦2,000. This is the published schedule; it is
 * configuration, not a constant of nature — if Paystack changes it, this object
 * changes and the margin reports change with it.
 */
export interface GatewayFeeSchedule {
  readonly rateBps: number;
  readonly flatKobo: Kobo;
  readonly capKobo: Kobo;
}

export const DEFAULT_GATEWAY_FEE: GatewayFeeSchedule = {
  rateBps: 150, // 1.5%
  flatKobo: 10_000, // ₦100
  capKobo: 200_000, // ₦2,000
};

/** Compute the gateway fee charged by the payment provider on an online payment. */
export function computeGatewayFee(
  paidKobo: Kobo,
  schedule: GatewayFeeSchedule = DEFAULT_GATEWAY_FEE,
): Kobo {
  assertKobo(paidKobo, 'paidKobo');
  if (paidKobo === 0) return 0;
  const percentage = applyBps(paidKobo, schedule.rateBps);
  return Math.min(percentage + schedule.flatKobo, schedule.capKobo);
}

/**
 * Platform margin on one online order.
 *
 * VHM bears the gateway fee out of its own revenue (FR-031), so margin is:
 *
 *   commission + customer service fee − gateway fee
 *
 * This function exists because that sum can be **negative**. On a small order the
 * ₦100 flat component of the gateway fee can exceed 5% commission plus a ₦50
 * service fee, and the platform pays to process it. That is a commercial choice,
 * not a bug — but it must be visible, never silent (FR-031a).
 *
 * Cash orders never reach this path: there is no gateway fee and no commission.
 */
export interface MarginInput {
  readonly commissionKobo: Kobo;
  readonly serviceFeeKobo: Kobo;
  readonly paidKobo: Kobo;
  readonly gatewaySchedule?: GatewayFeeSchedule;
}

export interface MarginResult {
  readonly commissionKobo: Kobo;
  readonly serviceFeeKobo: Kobo;
  readonly gatewayFeeKobo: Kobo;
  /** Can be negative. That is the point of measuring it. */
  readonly netMarginKobo: number;
}

export function computePlatformMargin(input: MarginInput): MarginResult {
  const commissionKobo = assertKobo(input.commissionKobo, 'commissionKobo');
  const serviceFeeKobo = assertKobo(input.serviceFeeKobo, 'serviceFeeKobo');
  const gatewayFeeKobo = computeGatewayFee(input.paidKobo, input.gatewaySchedule);

  return {
    commissionKobo,
    serviceFeeKobo,
    gatewayFeeKobo,
    netMarginKobo: commissionKobo + serviceFeeKobo - gatewayFeeKobo,
  };
}
