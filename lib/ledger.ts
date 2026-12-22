/**
 * The business money ledger (FR-029, FR-030, FR-031, FR-031a, FR-034).
 *
 * ## The one rule
 *
 * `ledger_entries` is append-only and is the **only** record of a business's money.
 * A balance is never stored as truth; it is always a sum over the entries. The
 * `wallets.cached_balance_kobo` column is a read cache that a database trigger keeps
 * equal to the sum — and if the two ever disagree, the ledger wins (design.md,
 * "Decided: append-only ledger").
 *
 * Everything in this file is **pure**: the arithmetic of "what does one online
 * payment post" and "what is the balance" is separated from I/O so it can be proven
 * in unit tests without a database. The I/O wrapper (`postOrderPayment`) is the only
 * writer of `ledger_entries`, and it lives in the same file so there is one place
 * that knows the entry shapes.
 *
 * ## Sign convention
 *
 * `amount_kobo` is **signed**: a positive entry credits the business, a negative
 * entry debits it. available balance = SUM(amount_kobo). A held reserve is the sum
 * of the `reserve_hold` entries not yet released by a `reserve_release`; while it is
 * held it is part of what the business is owed but not yet available to pay out.
 *
 * ## What an online payment posts (FR-029, FR-031)
 *
 *   order_payment   +total paid (the full amount the customer paid)
 *   commission      −flat 2.5% commission, capped at ₦5,000 per order
 *                   (cash has NO ledger entry at all, AC-003)
 *   reserve_hold    −reserve, ONLY when the business has a non-zero reserve rate;
 *                   **the reserve is disabled by default (0) — decision 2026-12-22**
 *
 * The gateway fee (FR-031) is **not** posted to the business ledger — the platform
 * bears it. It goes to `platform_ledger_entries` so platform margin is measurable
 * and a negative margin is visible (FR-031a).
 *
 * So the business's net ledger movement for a ₦10,000 online order is:
 *   +10,000 − 250 (2.5% commission) = 9,750 available, no reserve held.
 */

import {
  computeCommission,
  computeReserve,
  computePlatformMargin,
  DEFAULT_COMMISSION,
  DEFAULT_RESERVE_BPS,
  type CommissionSchedule,
  type Kobo,
  computeGatewayFee,
} from './money';

// ── Types ───────────────────────────────────────────────────────────────────

export type LedgerEntryType =
  | 'order_payment'
  | 'commission'
  | 'reserve_hold'
  | 'reserve_release'
  | 'refund'
  | 'payout'
  | 'payout_reversal'
  | 'adjustment';

/**
 * A ledger entry in the shape needed to derive a balance.
 *
 * `amount_kobo` is signed: + credit, − debit.
 */
export interface LedgerEntryLike {
  readonly id?: string;
  readonly entryType: LedgerEntryType;
  readonly amountKobo: number;
  readonly releasesEntryId?: string | null;
}

/** The balance figures derived from a set of ledger entries (FR-029, AC-004). */
export interface WalletBalance {
  /** Sum of every entry — what the business can pay out today. */
  readonly availableKobo: number;
  /** Sum over reserve holds not yet released — owed, but not yet withdrawable. */
  readonly heldReserveKobo: number;
  /** available + held. Equals SUM(amount_kobo) by construction. */
  readonly totalOwedKobo: number;
}

/**
 * Derive the wallet balance from entries.
 *
 * AC-004's phrasing is exact: the sum of all entries equals available plus held
 * reserve. That is true by definition here — available is the literal sum of every
 * `amount_kobo`, and held is a separate view of the same rows. The function exists
 * so the property can be asserted in a test and so callers never re-implement the
 * sum by hand.
 *
 * A reserve release entry is a positive credit (a `reserve_release` of +500), which
 * moves that 500 out of "held" and into "available": available goes up, held goes
 * down, and the total is unchanged. Held is therefore the sum of holds whose
 * matching release does not exist yet.
 */
export function deriveWalletBalance(entries: readonly LedgerEntryLike[]): WalletBalance {
  let availableKobo = 0;
  let heldReserveKobo = 0;

  /** Holds keyed by their own id, so a release can cancel the one it names. */
  const holdsById = new Map<string, number>();
  const releasedHolds = new Set<string>();

  for (const entry of entries) {
    availableKobo += entry.amountKobo;

    if (entry.entryType === 'reserve_hold') {
      // A hold is a negative entry already included in `availableKobo`; the held
      // pot re-adds the magnitude of holds that have not been released.
      if (entry.id !== undefined) holdsById.set(entry.id, entry.amountKobo);
    } else if (entry.entryType === 'reserve_release' && entry.releasesEntryId) {
      releasedHolds.add(entry.releasesEntryId);
    }
  }

  for (const [id, amount] of holdsById) {
    if (!releasedHolds.has(id)) heldReserveKobo += Math.abs(amount);
  }

  return {
    availableKobo,
    heldReserveKobo,
    totalOwedKobo: availableKobo + heldReserveKobo,
  };
}

// ── One online payment → the entries it posts ───────────────────────────────

export interface OrderPaymentInput {
  readonly orderId: string;
  readonly businessId: string;
  /** What the customer actually paid (order total, including the flat service fee). */
  readonly paidKobo: Kobo;
  /** Commissionable value: the net goods subtotal, excluding tax/service/fee. */
  readonly commissionableKobo: Kobo;
  /** The customer-facing service fee, for platform margin (FR-031a). */
  readonly serviceFeeKobo: Kobo;
  /**
   * Reserve basis points held back. **Default 0 — reserve disabled 2026-12-22.**
   * A business can switch it on by setting `businesses.reserve_pct_bps`.
   */
  readonly reserveBps?: number;
  readonly schedule?: CommissionSchedule;
}

/**
 * One entry to be inserted, without the wallet id (resolved by the writer).
 * `reference` is deterministic so a retried posting is a no-op (FR-028).
 */
export interface PlannedEntry {
  readonly entryType: LedgerEntryType;
  readonly amountKobo: number;
  readonly memo: string;
  readonly reference: string;
  readonly releasesEntryId?: string | null;
}

/** Entries posted to the **business** ledger for one online payment. */
export interface OnlinePaymentPlan {
  readonly entries: readonly PlannedEntry[];
  readonly commissionKobo: Kobo;
  readonly reserveKobo: Kobo;
  /** The platform-side entries for margin (FR-031a) — never in the business ledger. */
  readonly platformEntries: readonly {
    readonly entryType: 'commission_income' | 'service_fee_income' | 'gateway_fee_expense';
    readonly amountKobo: number;
    readonly memo: string;
    readonly reference: string;
  }[];
  readonly gatewayFeeKobo: Kobo;
  readonly netMarginKobo: number;
}

/**
 * Plan the ledger entries for one successful **online** payment.
 *
 * Cash never reaches this function: AC-003 says a cash order produces no commission
 * entry and no ledger entry at all (the platform never touches the money).
 *
 * The order of entries is not significant — a balance is a sum — but the references
 * are: every one is deterministic per order, so posting twice trips the UNIQUE
 * constraint instead of double-crediting.
 */
export function planOnlinePayment(input: OrderPaymentInput): OnlinePaymentPlan {
  const schedule = input.schedule ?? DEFAULT_COMMISSION;
  /* Reserve is OFF by default (client decision 2026-12-22). A business can still
   * switch it on via businesses.reserve_pct_bps — the entry is only posted when > 0. */
  const reserveBps = input.reserveBps ?? DEFAULT_RESERVE_BPS;

  const commissionKobo = computeCommission({
    commissionableKobo: input.commissionableKobo,
    paymentMethod: 'online',
    schedule,
  });
  const reserveKobo = computeReserve(input.paidKobo, reserveBps);
  const gatewayFeeKobo = computeGatewayFee(input.paidKobo);
  const margin = computePlatformMargin({
    commissionKobo,
    serviceFeeKobo: input.serviceFeeKobo,
    paidKobo: input.paidKobo,
  });

  const entries: PlannedEntry[] = [
    {
      entryType: 'order_payment',
      amountKobo: input.paidKobo,
      memo: 'Online payment received',
      reference: `order_payment:${input.orderId}`,
    },
  ];

  if (commissionKobo > 0) {
    entries.push({
      entryType: 'commission',
      amountKobo: -commissionKobo,
      memo: 'Platform commission',
      reference: `commission:${input.orderId}`,
    });
  }

  if (reserveKobo > 0) {
    entries.push({
      entryType: 'reserve_hold',
      amountKobo: -reserveKobo,
      memo: 'Refund reserve held',
      reference: `reserve_hold:${input.orderId}`,
    });
  }

  const platformEntries: Array<{
    readonly entryType: 'commission_income' | 'service_fee_income' | 'gateway_fee_expense';
    readonly amountKobo: number;
    readonly memo: string;
    readonly reference: string;
  }> = [];
  if (commissionKobo > 0) {
    platformEntries.push({
      entryType: 'commission_income',
      amountKobo: commissionKobo,
      memo: 'Commission earned',
      reference: `platform:commission:${input.orderId}`,
    });
  }
  if (input.serviceFeeKobo > 0) {
    platformEntries.push({
      entryType: 'service_fee_income',
      amountKobo: input.serviceFeeKobo,
      memo: 'Customer service fee',
      reference: `platform:service_fee:${input.orderId}`,
    });
  }
  if (gatewayFeeKobo > 0) {
    platformEntries.push({
      entryType: 'gateway_fee_expense',
      amountKobo: -gatewayFeeKobo,
      memo: 'Payment gateway fee (platform bears it)',
      reference: `platform:gateway_fee:${input.orderId}`,
    });
  }

  return {
    entries,
    commissionKobo,
    reserveKobo,
    platformEntries,
    gatewayFeeKobo,
    netMarginKobo: margin.netMarginKobo,
  };
}

// ── Payouts ────────────────────────────────────────────────────────────────

/** Payout floor from FR-033: ₦5,000, from `businesses.payout_min_kobo` default. */
export const PAYOUT_MIN_KOBO_DEFAULT: Kobo = 500_000;

/**
 * May this business request a payout of `amountKobo` right now? (FR-033)
 *
 * Refused when: the amount is not positive, below the minimum, or above what is
 * currently available (settled balance in the ledger, not counting the held
 * reserve — a held reserve is owed but not payable). Returns a reason so the wallet
 * screen can explain the refusal instead of just disabling a button.
 */
export function checkPayoutAllowed(args: {
  readonly amountKobo: Kobo;
  readonly availableKobo: Kobo;
  readonly minimumKobo?: Kobo;
}): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const minimum = args.minimumKobo ?? PAYOUT_MIN_KOBO_DEFAULT;

  if (!Number.isInteger(args.amountKobo) || args.amountKobo <= 0) {
    return { ok: false, reason: 'Enter an amount greater than zero.' };
  }
  if (args.amountKobo < minimum) {
    return {
      ok: false,
      reason: `The minimum payout is ${formatKoboLabel(minimum)}.`,
    };
  }
  if (args.amountKobo > args.availableKobo) {
    return { ok: false, reason: 'That amount is more than your available balance.' };
  }
  return { ok: true };
}

/** Small local formatter so this pure module needs no dependency for its message. */
function formatKoboLabel(kobo: number): string {
  const naira = Math.floor(kobo / 100);
  return `NGN ${naira.toLocaleString('en-NG')}`;
}

// ── Reserve release ─────────────────────────────────────────────────────────

/**
 * Which holds are due for release? (FR-034: held 7 days, then released.)
 *
 * Pure: given the unreleased holds with their `createdAt` and a `now`, return the
 * ones older than the hold window. The cron route turns this into entries.
 */
export interface ReserveHoldRow {
  readonly entryId: string;
  readonly businessId: string;
  readonly amountKobo: number; // the hold amount (negative)
  readonly createdAt: string; // ISO timestamp
}

export const RESERVE_HOLD_DAYS = 7;
const DAY_MS = 86_400_000;

export function holdsDueForRelease(
  holds: readonly ReserveHoldRow[],
  now: Date,
  holdDays: number = RESERVE_HOLD_DAYS,
): readonly ReserveHoldRow[] {
  const cutoff = now.getTime() - holdDays * DAY_MS;
  return holds.filter((hold) => new Date(hold.createdAt).getTime() <= cutoff);
}

/** The release entry for one hold: a positive credit that names the hold it releases. */
export function planReserveRelease(hold: ReserveHoldRow): PlannedEntry {
  return {
    entryType: 'reserve_release',
    amountKobo: Math.abs(hold.amountKobo),
    memo: 'Refund reserve released after 7 days',
    reference: `reserve_release:${hold.entryId}`,
    releasesEntryId: hold.entryId,
  };
}
