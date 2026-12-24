/**
 * Customer email verification tokens (pure).
 *
 * Shaped exactly like `lib/password-reset.ts`: a random token stored only as a SHA-256
 * digest, emailed as a link to `/account/verify?token=...`, single use, expiring, and
 * one open link per email (a new request replaces the old one).
 *
 * ## Why its own table rather than Supabase's confirmation email
 *
 * Same reason password reset is ours: this app has no `/auth/callback` route to
 * exchange a Supabase recovery link, and relying on Supabase's built-in SMTP brings
 * the email rate limit that made browser-side sign-up unusable. The account is allowed
 * immediately (unverified); verifying is an additive, optional step the dashboard
 * nudges.
 */

import { createHash, randomBytes } from 'node:crypto';

/** A verification link lives a day, not 30 minutes: it is not a credential to act with. */
export const VERIFY_TTL_HOURS = 24;

const TOKEN_BYTES = 32;

export interface GeneratedVerifyToken {
  readonly raw: string;
  readonly hash: string;
}

export function generateVerifyToken(): GeneratedVerifyToken {
  const raw = randomBytes(TOKEN_BYTES).toString('base64url');
  return { raw, hash: hashVerifyToken(raw) };
}

/** SHA-256 hex digest. Matches the `email_verifications_token_is_digest` constraint. */
export function hashVerifyToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** 32 bytes -> 43 base64url characters (no padding). */
export function isWellFormedVerifyToken(raw: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(raw);
}

export function verifyExpiresAt(from: Date = new Date()): string {
  const expiry = new Date(from.getTime());
  expiry.setUTCHours(expiry.getUTCHours() + VERIFY_TTL_HOURS);
  return expiry.toISOString();
}

export type VerifyUsability = 'usable' | 'used' | 'expired' | 'invalid';

export interface VerifyRecord {
  readonly usedAt: string | null;
  readonly expiresAt: string;
}

export function checkVerifyUsability(record: VerifyRecord, now: Date = new Date()): VerifyUsability {
  if (record.usedAt !== null) return 'used';
  const expiry = new Date(record.expiresAt);
  if (Number.isNaN(expiry.getTime())) return 'invalid';
  if (expiry.getTime() <= now.getTime()) return 'expired';
  return 'usable';
}

export const VERIFY_USABILITY_MESSAGE: Record<Exclude<VerifyUsability, 'usable'>, string> = {
  used: 'This verification link has already been used.',
  expired: 'This verification link has expired. Request a new one from your account page.',
  invalid: 'This verification link is not valid.',
};

/** One message for every "resend" outcome, so the page cannot be used to find accounts. */
export const VERIFY_REQUESTED_MESSAGE =
  'If that email is registered and not verified, we have sent a verification link to it.';

export function buildVerifyUrl(
  rawToken: string,
  baseUrl = process.env.PLATFORM_BASE_URL ?? 'https://order.vhm.ng',
): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return `${trimmed}/account/verify?token=${encodeURIComponent(rawToken)}`;
}
