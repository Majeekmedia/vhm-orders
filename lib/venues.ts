/**
 * Venues and service points (FR-013, FR-015, FR-016).
 *
 * A **venue** is an operating unit — a restaurant, a bar, a hotel, a court. A **service
 * point** is a place inside it that a QR code sticks to — table 4, room 12, court 2.
 *
 * ## The design decision that matters
 *
 * `service_points` is one table with a `kind` discriminator, not three tables
 * (`tables`, `rooms`, `courts`). All three behave identically — they take orders, they
 * have a QR, they are activated for a shift — and three tables would mean three copies
 * of every query, three policies and three bugs. The kind exists so the UI can say
 * "Table 4" instead of "service point 4", and nothing else.
 *
 * ## Why a QR token is separate from the id
 *
 * The token is printed on a physical sticker and cannot be recalled. That is exactly why
 * it must be separate from the row's primary key: rotating a leaked token must be
 * possible without reprinting anything else, and the id must never be a bearer
 * credential that can be guessed from another id.
 */

import { randomBytes } from 'node:crypto';

export const SERVICE_POINT_KINDS = ['table', 'room', 'court', 'counter'] as const;
export type ServicePointKind = (typeof SERVICE_POINT_KINDS)[number];

export const VENUE_KINDS = ['restaurant', 'bar', 'hotel', 'court'] as const;
export type VenueKind = (typeof VENUE_KINDS)[number];

export const KIND_LABELS: Record<ServicePointKind, string> = {
  table: 'Table',
  room: 'Room',
  court: 'Court',
  counter: 'Counter',
};

export const VENUE_KIND_LABELS: Record<VenueKind, string> = {
  restaurant: 'Restaurant',
  bar: 'Bar',
  hotel: 'Hotel',
  court: 'Court',
};

export interface VenueInput {
  readonly name: string;
  readonly kind: string;
}

export interface ServicePointInput {
  readonly label: string;
  readonly kind: string;
  readonly capacity?: number | null;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly name: string;
  readonly kind: string;
}

export function validateVenue(input: VenueInput): ValidationResult {
  const errors: Record<string, string> = {};
  const name = input.name.trim();

  if (name.length === 0) errors['name'] = 'A venue name is required.';
  else if (name.length > 60) errors['name'] = 'Venue name must be 60 characters or fewer.';

  if (!(VENUE_KINDS as readonly string[]).includes(input.kind)) {
    errors['kind'] = 'Choose a venue type.';
  }

  return { valid: Object.keys(errors).length === 0, errors, name, kind: input.kind };
}

export function validateServicePoint(input: ServicePointInput): ValidationResult {
  const errors: Record<string, string> = {};
  const label = input.label.trim();

  if (label.length === 0) errors['label'] = 'A label is required — for example “Table 4”.';
  else if (label.length > 40) errors['label'] = 'Label must be 40 characters or fewer.';

  if (!(SERVICE_POINT_KINDS as readonly string[]).includes(input.kind)) {
    errors['kind'] = 'Choose a type.';
  }

  const capacity = input.capacity ?? null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 0 || capacity > 100)) {
    errors['capacity'] = 'Capacity must be a whole number between 0 and 100.';
  }

  return { valid: Object.keys(errors).length === 0, errors, name: label, kind: input.kind };
}

/**
 * A QR token: 16 random bytes as 32 hex characters.
 *
 * Hex rather than base64url because this ends up in a URL path that people may read out
 * or retype from a sticker, and hex has no case sensitivity or ambiguous characters.
 *
 * 16 bytes is 128 bits — far beyond guessing, and short enough to print.
 */
export function generateQrToken(): string {
  return randomBytes(16).toString('hex');
}

/**
 * The URL a QR code encodes.
 *
 * Always the canonical path form (`order.vhm.ng/<slug>/t/<token>`), never a subdomain:
 * the path is canonical at launch (FR-002a), and a QR printed today must still work if
 * the business later moves to a custom domain. The token is the only part that changes.
 */
export function servicePointUrl(
  slug: string,
  qrToken: string,
  baseUrl = process.env.PLATFORM_BASE_URL ?? 'https://order.vhm.ng',
): string {
  const root = baseUrl.replace(/\/+$/, '');
  return `${root}/${slug}/t/${qrToken}`;
}

/**
 * Is this token well-formed?
 *
 * Checked before a database lookup so a malformed scan (a stray URL, a truncated
 * sticker) costs nothing and cannot be used to enumerate tokens by timing.
 */
export function isWellFormedQrToken(token: string): boolean {
  return /^[0-9a-f]{32}$/.test(token);
}

/**
 * May this service point start a session right now?
 *
 * FR-016: a point is inactive until staff activate it. Scanning an inactive sticker must
 * say "ask a member of staff" rather than silently creating an order nobody will see.
 */
export type ActivationState =
  | { readonly active: true }
  | { readonly active: false; readonly reason: 'inactive' | 'venue_inactive' };

export function checkServicePointUsable(
  point: { readonly status: string },
  venue: { readonly isActive: boolean },
): ActivationState {
  if (!venue.isActive) return { active: false, reason: 'venue_inactive' };
  if (point.status !== 'active') return { active: false, reason: 'inactive' };
  return { active: true };
}

export const ACTIVATION_MESSAGE: Record<'inactive' | 'venue_inactive', string> = {
  inactive: 'This table is not open for ordering yet. Please ask a member of staff.',
  venue_inactive: 'This part of the business is closed right now.',
};

/**
 * Next label in a sequence, for the "add 10 tables" convenience.
 *
 * Returns null when the last label has no trailing number, because "Terrace" + 1 is not
 * a label and guessing would produce "Terrace1".
 */
export function nextLabel(previous: string): string | null {
  const match = /^(.*?)(\d+)$/.exec(previous.trim());
  if (!match) return null;
  const [, prefix, digits] = match;
  const next = String(Number(digits) + 1).padStart(digits!.length, '0');
  return `${prefix}${next}`;
}
