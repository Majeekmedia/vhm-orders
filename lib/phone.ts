/**
 * Phone number validation shared by the public signup request (FR-005) and the
 * business contact phone in the customer theme (FR-007).
 *
 * Both accept the same shapes: Nigerian local numbers with spaces or dashes, and
 * international numbers with a leading `+`. The rule is deliberately not a full
 * libphonenumber parse: the platform stores and displays the number, it never
 * dials it, and a stricter rule would reject numbers a real person can be reached on.
 */

/**
 * Optional leading `+`, then 7-15 digits with spaces, hyphens or parentheses
 * allowed between them. Rejects letters and stray punctuation so the stored value
 * is something staff can actually call.
 */
const PHONE_PATTERN = /^\+?[0-9()\-\s]{7,20}$/;

/** Digits only, for `tel:` links and the "is it long enough" length check. */
export function digitsOnly(phone: string): string {
  return phone.replace(/[^0-9]/g, '');
}

/** True when `raw` is a usable phone number. An empty string is not valid here. */
export function isValidPhoneNumber(raw: string): boolean {
  const phone = raw.trim();
  if (phone === '') return false;
  return PHONE_PATTERN.test(phone) && digitsOnly(phone).length >= 7;
}
