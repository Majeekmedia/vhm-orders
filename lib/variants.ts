/**
 * Variant rules for FR-011: "An item may have one variant group with exactly one
 * required selection (e.g. Full / Half)".
 *
 * ## What a variant is here
 *
 * A flat list of options hanging off one item (`menu_variants`), each with a price
 * *delta* from the item's base price. The catalogue resolver prices
 * `base + variant delta`, and refuses an item with variants unless exactly one is
 * chosen (see `lib/catalogue.ts`, `variant_required`). The manager therefore does not
 * need to "enable variants" separately: adding a first variant turns the item into a
 * variant item, and removing the last returns it to a plain price.
 *
 * ## Why validation lives here and not in the server action
 *
 * A server action is not importable by tests without a Next runtime, and these rules
 * decide whether a customer is charged a delta they did not choose. Pure and
 * testable beats copied into a form.
 */

import { parseNairaToKobo } from './naira';

/** A variant option as the console reads it. */
export interface VariantView {
  readonly id: string;
  readonly itemId: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly isDefault: boolean;
  readonly sortOrder: number;
}

export interface VariantValidation {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, string>>;
}

/** Name length limit, the same the `menu_variants_name_not_blank` check enforces. */
export const VARIANT_NAME_MAX = 60;

/** A delta ceiling so a typed kobo value cannot be stored as a naira price by accident. */
export const VARIANT_DELTA_MAX = 100_000_000; // ₦1,000,000

/**
 * Validate the request to add one variant to an item.
 *
 * `siblingNames` are the variants the item already has. FR-011 says one variant
 * *group* with exactly one required selection; the group is the item's variant list,
 * and the requirement is about a mandatory selection, not a cap on how many options
 * the manager may offer. So the only name rule here is that two options of the same
 * item cannot share a name.
 */
export function validateVariantInput(input: {
  readonly name: string;
  readonly priceDeltaKobo: number | null;
  readonly siblingNames: readonly string[];
}): VariantValidation {
  const errors: Record<string, string> = {};

  const name = input.name.trim();
  if (name === '') errors['name'] = 'A variant name is required.';
  else if (name.length > VARIANT_NAME_MAX) {
    errors['name'] = `Variant name must be ${VARIANT_NAME_MAX} characters or fewer.`;
  } else if (input.siblingNames.some((sib) => sib.trim().toLowerCase() === name.toLowerCase())) {
    errors['name'] = 'This item already has a variant with that name.';
  }

  if (input.priceDeltaKobo === null) {
    errors['priceDelta'] = 'Enter a price delta such as 0, 500 or 1500.50.';
  } else if (!Number.isInteger(input.priceDeltaKobo)) {
    errors['priceDelta'] = 'The price delta must be a whole number of kobo.';
  } else if (Math.abs(input.priceDeltaKobo) > VARIANT_DELTA_MAX) {
    errors['priceDelta'] = 'That delta looks too high. Enter naira, not kobo.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Parse a signed naira delta into integer kobo.
 *
 * `parseNairaToKobo` deliberately refuses a minus sign ("prices are positive and
 * simple"). A variant delta is the one place where a negative value is meaningful: a
 * "Half" portion may be cheaper than the base. So this wraps it with the sign split
 * out first, and the unsigned half still goes through the same exact parser — a delta
 * of `1500.55` must convert exactly or be refused, exactly like a base price.
 */
export function parseVariantDeltaToKobo(input: string): number | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed === '') return null;

  // A leading minus is the only sign allowed. Anything else ("1e5", "--5") falls
  // through to the parser below and is refused there.
  const negative = trimmed.startsWith('-');
  const unsigned = (negative ? trimmed.slice(1) : trimmed).trim();

  // `parseNairaToKobo` is imported lazily below (static import) to keep one exact
  // parser for the digits.
  const magnitude = parseNairaToKobo(unsigned);
  if (magnitude === null) return null;

  return negative ? -magnitude : magnitude;
}

/**
 * Choose which variant becomes the default when a manager deletes the current one.
 *
 * `menu_variants` has a partial unique index allowing at most one default per item,
 * and the UI pre-selects the default in the detail sheet. So after a delete we must
 * decide: if none remains, no default; if a default remains, keep it; otherwise
 * promote the first by sort order. Pure so the rule is pinned by a test.
 */
export function nextDefaultAfterDelete(
  remaining: readonly { readonly id: string; readonly isDefault: boolean; readonly sortOrder: number }[],
): string | null {
  if (remaining.length === 0) return null;
  const existing = remaining.find((variant) => variant.isDefault);
  if (existing) return existing.id;
  const sorted = [...remaining].sort((a, b) => a.sortOrder - b.sortOrder);
  return sorted[0]?.id ?? null;
}
