/**
 * Per-venue availability and price overrides (FR-013).
 *
 * FR-013: "An item may be offered at some venues and not others, and may carry a
 * venue-specific price overriding the business price."
 *
 * ## How the row means what it means
 *
 * `venue_items` is sparse on purpose: **no row** means the item is offered at this
 * venue at the business price. So there are three states for an (item, venue) pair:
 *
 *   1. no row                         -> offered at the business price
 *   2. row, is_available = false      -> excluded from this venue
 *   3. row, price_override_kobo set   -> offered at this venue-specific price
 *
 * The UI therefore has to decide, given "offered?" and "price?" which row to write
 * (or that the row should be deleted). That decision is pure and unit-tested here so
 * the three states cannot drift apart by being re-implemented in the action.
 */

import { parseNairaToKobo } from './naira';

export interface VenueItemState {
  readonly offered: boolean;
  /** Null means "use the business price". */
  readonly priceOverrideKobo: number | null;
}

export type VenueItemWrite =
  | { readonly kind: 'delete' }
  | { readonly kind: 'upsert'; readonly isAvailable: boolean; readonly priceOverrideKobo: number | null };

/**
 * Decide what to write for one (item, venue) pair.
 *
 * - Not offered -> an explicit `is_available: false` row (an exclusion needs a row).
 * - Offered, no override -> delete any row, restoring the sparse "offered everywhere
 *   at the business price" meaning. Writing `is_available: true` with a null override
 *   would be a fourth, redundant representation of state 1.
 * - Offered with an override -> an upsert carrying the price.
 */
export function decideVenueItemWrite(state: VenueItemState): VenueItemWrite {
  if (!state.offered) {
    return { kind: 'upsert', isAvailable: false, priceOverrideKobo: null };
  }
  if (state.priceOverrideKobo === null) {
    return { kind: 'delete' };
  }
  return { kind: 'upsert', isAvailable: true, priceOverrideKobo: state.priceOverrideKobo };
}

/** Largest override accepted, in kobo, so a kobo value cannot land in a naira field. */
export const PRICE_OVERRIDE_MAX_KOBO = 1_000_000_000; // ₦10,000,000

/**
 * Parse an override price typed in naira. Empty means "no override" (null).
 *
 * Uses the exact naira parser: `1500.555` is refused rather than rounded, because a
 * venue price that silently differs from what the manager typed is a billing bug.
 */
export function parsePriceOverrideNaira(raw: string): { readonly value: number | null; readonly error: string | null } {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: null, error: null };

  // Imported lazily to keep this module's dependency direction obvious: naira is the
  // single exact parser for typed prices.
  const parsed = parseNairaToKobo(trimmed);
  if (parsed === null) {
    return { value: null, error: 'Enter a price in naira, such as 1500 or 1500.50, or leave blank.' };
  }
  if (parsed <= 0) {
    return { value: null, error: 'A price must be more than zero. Leave blank to use the business price.' };
  }
  if (parsed > PRICE_OVERRIDE_MAX_KOBO) {
    return { value: null, error: 'That price looks too high. Enter naira, not kobo.' };
  }
  return { value: parsed, error: null };
}
