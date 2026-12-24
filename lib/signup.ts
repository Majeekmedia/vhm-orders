/**
 * Public signup request validation (FR-005).
 *
 * A visitor describes their business; the platform records a *pending request*
 * for the super admin. Nothing here creates a business, a user or a slug - that
 * happens only on approval (FR-006) through provisioning.
 *
 * Kept pure and dependency-free so every rule is testable in milliseconds and the
 * same rules are used by the form, the server action and the tests.
 */

import { isValidPhoneNumber } from './phone';

export interface SignupRequestInput {
  readonly businessName: string;
  readonly contactName: string;
  readonly email: string;
  readonly phone: string;
  readonly businessType: string;
  /** Client decision 2026-12-24: every venue kind the business runs (checkboxes). */
  readonly venueTypes?: readonly string[];
  readonly venueCount: string;
  readonly message?: string;
}

export interface SignupRequestValues {
  readonly businessName: string;
  readonly contactName: string;
  readonly email: string;
  readonly phone: string;
  readonly businessType: string;
  /** Venue kinds ticked at signup, in the canonical order. Empty when none ticked. */
  readonly venueTypes: readonly string[];
  /** Null when the visitor did not state a count; the column allows null. */
  readonly venueCount: number | null;
  readonly message: string | null;
}

export interface SignupValidation {
  readonly valid: boolean;
  readonly values: SignupRequestValues;
  /** Field key -> message. Empty when valid. */
  readonly fieldErrors: Readonly<Record<string, string>>;
}

/**
 * Business types mirror the `venue_kind` enum, because a business type in this
 * platform is what it serves. Kept as a list here so the form can render options
 * without importing database enum values into the client.
 */
export const BUSINESS_TYPES = ['restaurant', 'bar', 'hotel', 'court'] as const;

/**
 * The venue kinds a business can tick at signup (client decision 2026-12-24).
 *
 * Same list as `BUSINESS_TYPES`, with the label and a one-line description the form
 * shows next to each checkbox so an owner knows what each kind means for them.
 */
export const VENUE_TYPE_OPTIONS: readonly {
  readonly value: (typeof BUSINESS_TYPES)[number];
  readonly label: string;
  readonly description: string;
}[] = [
  { value: 'restaurant', label: 'Restaurant', description: 'Table service, kitchen orders' },
  { value: 'bar', label: 'Bar', description: 'Drinks, bar counter orders' },
  { value: 'court', label: 'Basketball court', description: 'Court bookings and orders' },
  { value: 'hotel', label: 'Hotel', description: 'Rooms, reception and room service' },
];

/**
 * Clean a submitted venue-type list: keep only known kinds, de-duplicate, and return
 * them in the canonical order so the stored array is stable.
 */
export function normaliseVenueTypes(raw: readonly string[] | undefined): string[] {
  const wanted = new Set((raw ?? []).map((value) => String(value).trim().toLowerCase()));
  return BUSINESS_TYPES.filter((type) => wanted.has(type));
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignupRequest(input: SignupRequestInput): SignupValidation {
  const fieldErrors: Record<string, string> = {};

  const businessName = (input.businessName ?? '').trim();
  if (businessName === '') {
    fieldErrors['businessName'] = 'Business name is required.';
  } else if (businessName.length > 120) {
    fieldErrors['businessName'] = 'Business name must be 120 characters or fewer.';
  }

  const contactName = (input.contactName ?? '').trim();
  if (contactName === '') {
    fieldErrors['contactName'] = 'Your name is required.';
  } else if (contactName.length > 120) {
    fieldErrors['contactName'] = 'Name must be 120 characters or fewer.';
  }

  const email = (input.email ?? '').trim().toLowerCase();
  if (email === '') {
    fieldErrors['email'] = 'Email is required.';
  } else if (!EMAIL_PATTERN.test(email)) {
    fieldErrors['email'] = 'That is not a valid email address.';
  } else if (email.length > 254) {
    fieldErrors['email'] = 'That email address is too long.';
  }

  const phone = (input.phone ?? '').trim();
  if (phone === '') {
    fieldErrors['phone'] = 'Phone number is required.';
  } else if (!isValidPhoneNumber(phone)) {
    fieldErrors['phone'] = 'Enter a phone number we can reach you on.';
  }

  const businessType = (input.businessType ?? '').trim().toLowerCase();
  if (businessType === '') {
    fieldErrors['businessType'] = 'Choose a business type.';
  } else if (!(BUSINESS_TYPES as readonly string[]).includes(businessType)) {
    fieldErrors['businessType'] = 'Choose one of the listed business types.';
  }

  /*
   * Client decision 2026-12-24: the owner ticks every venue kind the business runs.
   * At least one is required - a business with no venue kind has nothing to set up.
   */
  const venueTypes = normaliseVenueTypes(input.venueTypes);
  if (venueTypes.length === 0) {
    fieldErrors['venueTypes'] = 'Tick at least one kind of venue your business has.';
  }

  const rawCount = (input.venueCount ?? '').trim();
  let venueCount: number | null = null;
  if (rawCount !== '') {
    if (!/^\d{1,4}$/.test(rawCount)) {
      fieldErrors['venueCount'] = 'Enter a whole number of venues.';
    } else {
      const parsed = Number.parseInt(rawCount, 10);
      if (parsed <= 0) {
        fieldErrors['venueCount'] = 'Enter at least 1 venue.';
      } else if (parsed > 1000) {
        fieldErrors['venueCount'] = 'That number seems too high. Contact us instead.';
      } else {
        venueCount = parsed;
      }
    }
  }

  const rawMessage = (input.message ?? '').trim();
  if (rawMessage.length > 1000) {
    fieldErrors['message'] = 'Message must be 1000 characters or fewer.';
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    values: {
      businessName,
      contactName,
      email,
      phone,
      businessType,
      venueTypes,
      venueCount,
      message: rawMessage === '' ? null : rawMessage,
    },
    fieldErrors,
  };
}

/*
 * Decision helpers (FR-006).
 *
 * A request is decided once. Approving or rejecting a request that is no longer
 * pending must not do anything twice - the acceptance criterion says approving
 * again creates nothing. These helpers are where that rule is stated in one place
 * so both the server action and the tests agree on it.
 */

export type SignupRequestStatus = 'pending' | 'approved' | 'rejected';

export interface SignupDecisionCheck {
  /** True when a decision may be applied to the request's current status. */
  readonly decidable: boolean;
  /** Why not, when `decidable` is false. Safe to show the admin. */
  readonly message: string | null;
}

/**
 * Is this request still open for an approve/reject decision?
 *
 * A decided request is final. Re-approving a request that already produced a
 * business must create nothing - that is the idempotency FR-006 asks for - and the
 * cleanest way to guarantee it is to refuse to re-decide at all.
 */
export function checkSignupDecidable(status: SignupRequestStatus): SignupDecisionCheck {
  if (status === 'pending') return { decidable: true, message: null };
  if (status === 'approved') {
    return {
      decidable: false,
      message: 'This request has already been approved.',
    };
  }
  return { decidable: false, message: 'This request has already been rejected.' };
}

/** Minimum length of a rejection reason. */
export const REJECTION_REASON_MIN = 4;
export const REJECTION_REASON_MAX = 500;

export interface RejectionReasonCheck {
  readonly valid: boolean;
  /** Trimmed reason, ready to store. Empty when invalid. */
  readonly reason: string;
  readonly message: string | null;
}

/**
 * Validate the reason recorded when a signup request is rejected (FR-006).
 *
 * Required, because the applicant is told why. A blank reason turns a rejection
 * into a silent "no" and leaves nobody able to explain the decision later.
 */
export function validateRejectionReason(raw: string): RejectionReasonCheck {
  const reason = (raw ?? '').trim();
  if (reason.length === 0) {
    return { valid: false, reason: '', message: 'A reason is required so the applicant can be told why.' };
  }
  if (reason.length < REJECTION_REASON_MIN) {
    return {
      valid: false,
      reason: '',
      message: `The reason must be at least ${REJECTION_REASON_MIN} characters.`,
    };
  }
  if (reason.length > REJECTION_REASON_MAX) {
    return {
      valid: false,
      reason: '',
      message: `The reason must be ${REJECTION_REASON_MAX} characters or fewer.`,
    };
  }
  return { valid: true, reason, message: null };
}
