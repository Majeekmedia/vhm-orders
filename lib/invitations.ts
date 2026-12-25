/**
 * Staff invitations (FR-043).
 *
 * ## The shape of the flow
 *
 *   1. A manager enters an email, a name and a role.
 *   2. An invitation **row** is created — no account exists yet.
 *   3. The invitee receives a link containing a random token.
 *   4. They open it, set a password, and the account is created.
 *   5. Acceptance atomically consumes the token and creates the membership.
 *
 * The gap between 2 and 5 is the whole point: the business has a record of the intent,
 * the invitee has control over whether it becomes real, and the manager can revoke it
 * in between.
 *
 * ## What this module does and does not do
 *
 * Pure functions only: token generation, hashing, validation, and the decision of
 * whether an invitation is still usable. No database, no email — so every rule is
 * testable in milliseconds, and the same rules are used by the send action, the accept
 * page and the list screen. Three copies would drift.
 *
 * ## Why the raw token is returned alongside the hash
 *
 * The hash goes in the database; the raw token goes in the email. They are produced
 * together here so the caller cannot store one and forget the other.
 */

import { createHash, randomBytes } from 'node:crypto';

/** Invitations last a week. Long enough to be practical, short enough to expire. */
export const INVITATION_TTL_DAYS = 7;

/** 32 random bytes: 256 bits, well beyond guessing. */
export const TOKEN_BYTES = 32;

export interface GeneratedToken {
  /** Goes in the email link. Never stored, never logged. */
  readonly raw: string;
  /** Goes in the database. */
  readonly hash: string;
}

/**
 * Generate an invitation token and its digest.
 *
 * `randomBytes` rather than `Math.random`, `crypto.randomUUID` or a timestamp: this is
 * a bearer credential. Anything predictable means an attacker can enumerate
 * outstanding invitations and join a business.
 *
 * The raw token is base64url so it survives being placed in a URL path or query
 * without escaping.
 */
export function generateInvitationToken(): GeneratedToken {
  const raw = randomBytes(TOKEN_BYTES).toString('base64url');
  return { raw, hash: hashInvitationToken(raw) };
}

/** SHA-256 hex digest. Matches the `token_hash` check constraint. */
export function hashInvitationToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** A token is plausible if it is a base64url string of the expected length. */
export function isWellFormedToken(raw: string): boolean {
  // 32 bytes → 43 base64url characters (no padding).
  return /^[A-Za-z0-9_-]{43}$/.test(raw);
}

export interface InvitationInput {
  readonly email: string;
  readonly displayName: string;
  readonly roleId: string;
}

export interface InvitationValidation {
  readonly valid: boolean;
  /** Field name → message, so the form can mark the right input. */
  readonly errors: Readonly<Record<string, string>>;
  /** Email normalised to lowercase, which is what gets stored. */
  readonly email: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface InviteeValidation {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly email: string;
}

/**
 * Validate the person being invited (email + display name), independent of the role.
 *
 * Split out from `validateInvitation` so the "new role" path applies exactly the same
 * email and name rules — a second copy of them is how the two paths would diverge.
 */
export function validateInvitee(input: { email: string; displayName: string }): InviteeValidation {
  const errors: Record<string, string> = {};

  const email = input.email.trim().toLowerCase();

  if (email === '') {
    errors['email'] = 'An email address is required.';
  } else if (!EMAIL_PATTERN.test(email)) {
    errors['email'] = 'That is not a valid email address.';
  } else if (email.length > 254) {
    // RFC 5321 practical limit.
    errors['email'] = 'That email address is too long.';
  }

  const name = input.displayName.trim();
  if (name.length === 0) {
    errors['displayName'] = 'A name is required — it is what staff see on the board.';
  } else if (name.length > 120) {
    errors['displayName'] = 'Name must be 120 characters or fewer.';
  }

  return { valid: Object.keys(errors).length === 0, errors, email };
}

/**
 * Validate an invitation before anything is written.
 *
 * Returns every problem at once. A manager filling in a form should not discover
 * three issues one submission at a time.
 */
export function validateInvitation(input: InvitationInput): InvitationValidation {
  const invitee = validateInvitee(input);
  const errors: Record<string, string> = { ...invitee.errors };

  if (!UUID_PATTERN.test(input.roleId)) {
    errors['roleId'] = 'Choose a role.';
  }

  return { valid: Object.keys(errors).length === 0, errors, email: invitee.email };
}

export type InvitationState = 'pending' | 'accepted' | 'revoked' | 'expired';

export interface InvitationRecord {
  readonly status: InvitationState;
  /** ISO timestamp. */
  readonly expiresAt: string;
}

export type UsabilityReason =
  | 'usable'
  | 'already_accepted'
  | 'revoked'
  | 'expired';

/**
 * Is this invitation still usable?
 *
 * Expiry is computed, not read from `status`. An invitation whose `expires_at` has
 * passed is unusable whether or not a cleanup job has run and set `status='expired'` —
 * depending on a cron job for a security property means the property is only true when
 * the job is healthy.
 */
export function checkUsability(
  invitation: InvitationRecord,
  now: Date = new Date(),
): UsabilityReason {
  if (invitation.status === 'accepted') return 'already_accepted';
  if (invitation.status === 'revoked') return 'revoked';

  const expiry = new Date(invitation.expiresAt);
  if (Number.isNaN(expiry.getTime())) {
    // An unparseable expiry is treated as expired: fail closed.
    return 'expired';
  }

  if (expiry.getTime() <= now.getTime()) return 'expired';

  return 'usable';
}

/** Customer-facing copy for each refusal reason. */
export const USABILITY_MESSAGE: Record<Exclude<UsabilityReason, 'usable'>, string> = {
  already_accepted: 'This invitation has already been used. If you need access again, ask for a new invitation.',
  revoked: 'This invitation was cancelled by the business. Ask them to send a new one.',
  expired: 'This invitation has expired. Ask the business to send a new one.',
};

/** When a freshly created invitation should expire. */
export function expiresAt(from: Date = new Date()): string {
  const expiry = new Date(from.getTime());
  expiry.setUTCDate(expiry.getUTCDate() + INVITATION_TTL_DAYS);
  return expiry.toISOString();
}

/**
 * Build the invitation link.
 *
 * The token is a **query parameter**, not a path segment: a path segment ends up in
 * server access logs and browser history as a distinct URL, and this token is a
 * credential. Nothing in this app logs the query string.
 *
 * The link always points at the canonical base domain, never at whatever host the
 * manager happened to be using — otherwise an invitation sent from a staging host
 * would be useless in production.
 */
export function buildInvitationUrl(
  rawToken: string,
  baseUrl = process.env.PLATFORM_BASE_URL ?? 'https://order.vhm.ng',
): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return `${trimmed}/invite?token=${encodeURIComponent(rawToken)}`;
}

/**
 * Would inviting this email create a duplicate?
 *
 * Returns the reason rather than a boolean so the form can explain itself. An email
 * that is already an active member is not an error worth blocking in every case —
 * a person can legitimately be invited to a second business — but re-inviting an
 * existing member of the *same* business is almost certainly a mistake.
 */
export type DuplicateReason = 'already_member' | 'already_invited' | 'none';

export function detectDuplicate(
  email: string,
  existingMembers: readonly { readonly email: string; readonly status: string }[],
  pendingInvitations: readonly { readonly email: string }[],
): DuplicateReason {
  const target = email.trim().toLowerCase();

  if (pendingInvitations.some((row) => row.email.toLowerCase() === target)) {
    return 'already_invited';
  }

  if (
    existingMembers.some(
      (row) => row.email.toLowerCase() === target && row.status === 'active',
    )
  ) {
    return 'already_member';
  }

  return 'none';
}

export const DUPLICATE_MESSAGE: Record<Exclude<DuplicateReason, 'none'>, string> = {
  already_invited: 'An invitation for that email is already outstanding.',
  already_member: 'That person is already a member of this business.',
};
