/**
 * Customer account rules (pure).
 *
 * The first customer-account milestone: history + saved details. The account is a
 * Supabase auth user (one per email, global) with a `customers` row per business the
 * customer has ordered from. This module holds the decisions that must be identical
 * wherever they are asked - the signup form, the server action, and the tests:
 *
 *   - what a valid signup looks like (name + phone are required; the owner's choice),
 *   - what a valid sign-in/sign-up message looks like (never reveals whether an
 *     account exists - the same rule as the staff door),
 *   - how a customer's saved details are normalised before storage.
 *
 * Nothing here touches the database, so every rule is provable in milliseconds.
 */

export const CUSTOMER_NAME_MAX = 120;
export const CUSTOMER_PHONE_MAX = 40;
export const CUSTOMER_EMAIL_MAX = 254;

/** The one message a failed customer sign-in returns, whatever the cause. */
export const CUSTOMER_SIGNIN_ERROR = 'Email or password is incorrect.';

/**
 * A message for a failed sign-up that must not leak whether the email exists.
 *
 * If the account already exists, the person is told to sign in (or reset the
 * password). If it does not, they are told the same thing in a way that does not
 * confirm absence - see `SIGNUP_EXISTS_MESSAGE` vs `SIGNUP_CREATED_MESSAGE`.
 */
export const SIGNUP_CREATED_MESSAGE =
  'Your account is ready. You can sign in now - check your email for a verification link when it arrives.';
export const SIGNUP_EXISTS_MESSAGE =
  'If that email can have an account, you can sign in or reset your password.';

export interface CustomerDetailsInput {
  readonly name: string;
  readonly phone: string;
  readonly email: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, string>>;
}

/** Normalise a customer's name: trimmed, collapsed internal whitespace. */
export function normaliseName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/**
 * Normalise a phone number for storage.
 *
 * Deliberately light: strip spaces and dashes but keep the leading + and digits. We do
 * not try to guess a national format because a business serves local and international
 * customers and an over-eager normaliser changes a number someone typed correctly.
 */
export function normalisePhone(raw: string): string {
  return raw.trim().replace(/[\s-]+/g, '');
}

/** Is this a plausible email for storage? (Server-side recipient validation is separate.) */
export function isPlausibleEmail(raw: string): boolean {
  const email = raw.trim();
  if (email.length < 3 || email.length > CUSTOMER_EMAIL_MAX) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Validate a customer sign-up.
 *
 * Name + phone are required here (the owner's decision), even though a guest may
 * order without them. The account exists to keep those details, so asking for them at
 * the one moment the person is choosing to have an account is the point.
 */
export function validateCustomerSignup(input: CustomerDetailsInput): ValidationResult {
  const errors: Record<string, string> = {};
  const name = normaliseName(input.name);
  const phone = normalisePhone(input.phone);
  const email = input.email.trim().toLowerCase();

  if (name === '') errors['name'] = 'Enter your name.';
  else if (name.length > CUSTOMER_NAME_MAX) {
    errors['name'] = `Name must be ${CUSTOMER_NAME_MAX} characters or fewer.`;
  }

  if (phone === '') errors['phone'] = 'Enter a phone number so the business can reach you.';
  else if (phone.length > CUSTOMER_PHONE_MAX) {
    errors['phone'] = `Phone number must be ${CUSTOMER_PHONE_MAX} characters or fewer.`;
  } else if (!/^\+?[0-9()]{6,}$/.test(phone)) {
    errors['phone'] = 'Enter a phone number using digits (a leading + is fine).';
  }

  if (email === '') errors['email'] = 'Enter your email address.';
  else if (!isPlausibleEmail(email)) errors['email'] = 'Enter an email address like name@example.com.';

  return { valid: Object.keys(errors).length === 0, errors };
}

/** Validate a customer sign-in (minimal, like the staff form: never confirm which field was wrong). */
export function validateCustomerSignin(input: { readonly email: string; readonly password: string }): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.email.trim() === '') errors['email'] = 'Enter your email address.';
  if (input.password === '') errors['password'] = 'Enter your password.';
  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * What a customer sees on the dashboard about verification.
 *
 * `unverified` drives the notice. The account is usable either way - the owner chose
 * "allow the account immediately (unverified) and verify later".
 */
export type VerificationStatus = 'verified' | 'unverified';

export function verificationStatus(emailVerified: boolean): VerificationStatus {
  return emailVerified ? 'verified' : 'unverified';
}

/** The notice text shown on the dashboard while unverified. */
export const UNVERIFIED_NOTICE =
  'Your email is not verified yet. Verify it so receipts and account recovery reach the right address.';

/**
 * The first non-empty value, or a dash.
 *
 * A `customers` row may store `''` (an empty-string column) rather than `null` when a
 * guest order carried no phone. A `?? fallback` check treats `''` as present and shows
 * a blank field, hiding the signup phone behind it - which is exactly the bug found in
 * the AC-3 browser test. Explicit blank handling lives here once.
 */
export function firstNonEmpty(
  ...values: readonly (string | null | undefined)[]
): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return null;
}

