/**
 * Naira ↔ kobo conversion for human input.
 *
 * Separate from `lib/money.ts` (arithmetic on already-integer amounts) and from the
 * server actions (which are not importable by tests without a Next runtime), because
 * this parser is the boundary where a typed price becomes a stored one — the single
 * place a customer's bill can be wrong by a factor of 100.
 *
 * A manager types naira. The database stores kobo. If that conversion is off by 100
 * somewhere, either every price is 100× too high or the business sells £5 meals.
 */

/**
 * Parse a naira amount typed by a human into integer kobo.
 *
 * Accepts `2500`, `2,500`, `2500.50`, `₦2,500`, ` 2500 `.
 *
 * Rejects anything it cannot convert **exactly**, including more than two decimal
 * places. `2500.555` is not a price; rounding it silently would mean the number
 * stored is not the number the manager typed, and they would have no way to know.
 *
 * Returns null on failure — the caller turns that into a field error.
 */
export function parseNairaToKobo(input: string): number | null {
  if (typeof input !== 'string') return null;

  // Strip the currency symbol first, then trim. Deliberately do NOT strip internal
  // whitespace: `"2500 50"` is a plausible typo for `2500.50`, and collapsing it to
  // `250050` would overcharge by 100×. Commas are unambiguous thousands separators
  // and are removed; a stray space is not, and is refused.
  const withoutSymbol = input.replace(/₦/g, '').trim();
  if (withoutSymbol === '') return null;

  // Any remaining whitespace is internal and ambiguous.
  if (/\s/.test(withoutSymbol)) return null;

  const cleaned = withoutSymbol.replace(/,/g, '');
  if (cleaned === '') return null;

  // Digits, optionally a decimal point with one or two places. No signs, no
  // exponents, no locale-specific separators: prices are positive and simple.
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;

  const [wholePart, fractionPart = ''] = cleaned.split('.');
  const naira = Number(wholePart);
  // "2.5" means 50 kobo, not 5.
  const kobo = Number(fractionPart.padEnd(2, '0'));

  if (!Number.isSafeInteger(naira) || !Number.isSafeInteger(kobo)) return null;

  const total = naira * 100 + kobo;
  return Number.isSafeInteger(total) ? total : null;
}

/**
 * Format kobo as a naira string for display in an input field.
 *
 * Deliberately not `formatNaira`: an input needs `2500.00` rather than `₦2,500.00`,
 * because a thousands separator and a currency symbol inside an editable field are
 * characters the manager has to delete before retyping.
 */
export function koboToNairaInput(kobo: number): string {
  if (!Number.isInteger(kobo) || kobo < 0) return '';
  return (kobo / 100).toFixed(2);
}
