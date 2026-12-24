/**
 * Venues and service points (FR-013, FR-015, FR-016).
 *
 * A **venue** is an operating unit — a restaurant, a bar, a hotel, a court. A **service
 * point** is a place inside it a guest can name — table 4, room 12, court 2.
 *
 * ## The QR belongs to the venue (client decision 2026-12-24)
 *
 * One QR per venue. The owner prints the same code many times and places it wherever
 * guests are — on tables in a bar or restaurant, on the wall of a basketball court, at
 * the reception desk of a hotel. Scanning it opens THAT VENUE's menu. If the venue has
 * tables and `ask_table_on_scan` is on, the guest is then asked which table they are at;
 * the answer is recorded on the order so staff know where to carry the food. A venue
 * with no tables (a court, a hotel reception) simply never asks.
 *
 * A service point therefore no longer has its own QR. `servicePoints.qr_token` still
 * exists in the database and is still accepted by the resolver, so a sticker printed
 * before this decision keeps working and resolves to its venue (with the table it names
 * pre-selected). Nothing new ever prints a per-table code.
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
  /** URL segment for the venue page. Generated from the name when absent. */
  readonly slug?: string;
  /** One or two sentences for the venue card. */
  readonly description?: string;
  /** Card photograph. https or root-relative. */
  readonly coverImageUrl?: string;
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
  readonly slug: string;
  readonly description: string;
  readonly coverImageUrl: string | null;
}

/** Turn a venue name into a usable URL segment. "Main Restaurant" -> "main-restaurant". */
export function venueSlugFromName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base.length >= 3 ? base : 'venue';
}

/**
 * Validate a venue.
 *
 * `slug` is optional; when absent it is derived from the name. The caller must still
 * check uniqueness within the business - this function cannot see other rows.
 */
export function validateVenue(input: VenueInput): ValidationResult {
  const errors: Record<string, string> = {};
  const name = input.name.trim();

  if (name.length === 0) errors['name'] = 'A venue name is required.';
  else if (name.length > 60) errors['name'] = 'Venue name must be 60 characters or fewer.';

  if (!(VENUE_KINDS as readonly string[]).includes(input.kind)) {
    errors['kind'] = 'Choose a venue type.';
  }

  /*
   * The slug is a URL segment, so it has the same grammar as a business slug: lowercase
   * letters, digits and single hyphens. Derived from the name when the owner leaves it
   * blank.
   *
   * A typed slug is NOT lowercased silently. `lib/slug.ts` makes the same choice for
   * business slugs: if someone types "MAIN", the UI should show them what is wrong, not
   * quietly rewrite what they asked for. The derived slug from the name IS lowercased,
   * because nobody typed it.
   */
  const typedSlug = (input.slug ?? '').trim();
  const slug = typedSlug === '' ? venueSlugFromName(name) : typedSlug;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    errors['slug'] = 'Use lowercase letters, numbers and hyphens only.';
  } else if (slug.length < 3 || slug.length > 40) {
    errors['slug'] = 'Slug must be between 3 and 40 characters.';
  }

  const description = (input.description ?? '').trim().slice(0, 280);
  const coverImageUrl = (input.coverImageUrl ?? '').trim();
  if (
    coverImageUrl !== '' &&
    !/^https:\/\/[^\s]+$/i.test(coverImageUrl) &&
    !(coverImageUrl.startsWith('/') && !coverImageUrl.startsWith('//'))
  ) {
    errors['coverImageUrl'] = 'Photo must be an https:// address or a path starting with /.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    name,
    kind: input.kind,
    slug,
    description,
    coverImageUrl: coverImageUrl === '' ? null : coverImageUrl,
  };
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

  /*
   * A service point has no slug or description - those are venue-level. The shared
   * ValidationResult carries them because a venue needs them, so they are returned empty
   * here rather than making a second result type for one caller.
   */
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    name: label,
    kind: input.kind,
    slug: '',
    description: '',
    coverImageUrl: null,
  };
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
 * The URL a venue's QR code encodes.
 *
 * Always the canonical path form (`order.vhm.ng/<slug>/t/<token>`), never a subdomain:
 * the path is canonical at launch (FR-002a), and a QR printed today must still work if
 * the business later moves to a custom domain. The token is the only part that changes.
 */
export function venueQrUrl(
  slug: string,
  qrToken: string,
  baseUrl = process.env.PLATFORM_BASE_URL ?? 'https://order.vhm.ng',
): string {
  const root = baseUrl.replace(/\/+$/, '');
  return `${root}/${slug}/t/${qrToken}`;
}

/**
 * The URL a QR code encodes for a service point.
 *
 * @deprecated Per-table QR codes were replaced by one code per venue on 2026-12-24.
 * Kept because a sticker printed before that date still resolves: the scan route
 * accepts a service point token as a legacy entry point into its venue. Do not print
 * new per-table codes — use `venueQrUrl`.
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
 * The public URL of a venue's own page: `<business>/v/<venue-slug>` (FR-009a).
 *
 * The `/v/` prefix is deliberate: `/zema/t/<token>` already uses the first segment for the
 * QR route, so a venue slug there could collide with a token prefix (a venue named "t"
 * would shadow the QR path). The prefix makes the two impossible to confuse.
 */
export function venuePageUrl(businessSlug: string, venueSlug: string): string {
  return `/${businessSlug}/v/${venueSlug}`;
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
