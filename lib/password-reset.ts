/**
 * Password reset tokens.
 *
 * Pure functions only, like `lib/invitations.ts`: token generation, expiry, and the
 * decision of whether a reset token is still usable. The database and the email are
 * the caller's job, so every rule here is testable in milliseconds.
 *
 * ## Why its own token table rather than Supabase's recovery link
 *
 * Supabase's `resetPasswordForEmail` sends the user to a redirect URL carrying a
 * recovery token, which needs an `/auth/callback` route to exchange it for a session.
 * This app has no such route, and relying on Supabase's built-in SMTP for it would
 * also bring back the rate limit that made browser-side sign-up unusable.
 *
 * So the token is ours: a random value, stored only as a SHA-256 digest, emailed as a
 * link to `/reset-password?token=...`, and consumed by a server action that sets the
 * password with the service role. One flow, no dependency on Supabase's email.
 */

import { createHash, randomBytes } from 'node:crypto';

/** A reset link is short-lived: 30 minutes, not a week like an invitation. */
export const RESET_TTL_MINUTES = 30;

/** 32 random bytes: 256 bits, the same strength as an invitation token. */
const TOKEN_BYTES = 32;

export interface GeneratedResetToken {
  /** Goes in the email link. Never stored, never logged. */
  readonly raw: string;
  /** Goes in the database. */
  readonly hash: string;
}

export function generateResetToken(): GeneratedResetToken {
  const raw = randomBytes(TOKEN_BYTES).toString('base64url');
  return { raw, hash: hashResetToken(raw) };
}

/** SHA-256 hex digest. Matches the `password_resets_token_is_digest` constraint. */
export function hashResetToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** A token is plausible if it is a base64url string of the expected length. */
export function isWellFormedResetToken(raw: string): boolean {
  // 32 bytes -> 43 base64url characters (no padding).
  return /^[A-Za-z0-9_-]{43}$/.test(raw);
}

/** When a reset requested now should expire. */
export function resetExpiresAt(from: Date = new Date()): string {
  const expiry = new Date(from.getTime());
  expiry.setUTCMinutes(expiry.getUTCMinutes() + RESET_TTL_MINUTES);
  return expiry.toISOString();
}

export type ResetUsability = 'usable' | 'used' | 'expired' | 'invalid';

export interface ResetRecord {
  readonly usedAt: string | null;
  readonly expiresAt: string;
}

/**
 * Decide whether a reset token can still be used.
 *
 * A record that cannot be read, or whose expiry cannot be parsed, is treated as
 * invalid: fail closed.
 */
export function checkResetUsability(record: ResetRecord, now: Date = new Date()): ResetUsability {
  if (record.usedAt !== null) return 'used';

  const expiry = new Date(record.expiresAt);
  if (Number.isNaN(expiry.getTime())) return 'invalid';
  if (expiry.getTime() <= now.getTime()) return 'expired';

  return 'usable';
}

/** Customer-facing copy for each refusal. */
export const RESET_USABILITY_MESSAGE: Record<Exclude<ResetUsability, 'usable'>, string> = {
  used: 'This reset link has already been used. Request a new one if you still need to change your password.',
  expired: 'This reset link has expired. Request a new one.',
  invalid: 'This reset link is not valid. Request a new one.',
};

/** Minimum password length, matching the invitation accept form. */
export const MIN_PASSWORD_LENGTH = 12;

/** One message for every request outcome, so the form cannot be used to find accounts. */
export const RESET_REQUESTED_MESSAGE =
  'If an account exists for that email, we have sent a password reset link to it.';

/** The reset link, built against the canonical base so staging links still work. */
export function buildResetUrl(
  rawToken: string,
  baseUrl = process.env.PLATFORM_BASE_URL ?? 'https://order.vhm.ng',
): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return `${trimmed}/reset-password?token=${encodeURIComponent(rawToken)}`;
}
