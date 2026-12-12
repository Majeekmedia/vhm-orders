/**
 * Business provisioning (FR-001, FR-002, FR-006, FR-041).
 *
 * Creating a business is not one insert — it is a business row, five preset roles,
 * their permissions, and an owner membership. Half of that existing is worse than
 * none of it: a business with no owner cannot be administered, and a business with
 * no roles cannot accept staff.
 *
 * So the whole operation is expressed as an ordered list of writes that the caller
 * runs inside **one** database transaction. This module deliberately does not talk
 * to the database itself — it builds and returns the plan, which makes every
 * decision unit-testable and keeps the I/O in one place.
 *
 * Order matters and is not arbitrary:
 *
 *   business → roles → role_permissions → owner membership → audit
 *
 * Roles must exist before the owner membership, because the membership references
 * a role. The audit entry is last so it records the completed state.
 */

import { PRESET_ROLES } from './permissions';
import { validateSlug, suggestSlug } from './slug';

export interface ProvisionBusinessInput {
  readonly name: string;
  /** Optional explicit slug. If absent, one is derived from the name. */
  readonly slug?: string;
  readonly ownerEmail: string;
  readonly ownerName: string;
  readonly timezone?: string;
  readonly currency?: string;
  /** Super admin who ran the provisioning, for the audit trail. */
  readonly actorId: string;
}

export interface ProvisionValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
  /** The slug that would actually be used. */
  readonly slug: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate a provisioning request before any write happens.
 *
 * Returns every problem at once rather than the first, because a super admin
 * filling in a form should not discover four issues one at a time.
 */
export function validateProvisionInput(input: ProvisionBusinessInput): ProvisionValidation {
  const errors: string[] = [];

  const name = input.name.trim();
  if (name.length === 0) {
    errors.push('Business name is required.');
  } else if (name.length > 120) {
    errors.push('Business name must be 120 characters or fewer.');
  }

  const rawSlug = (input.slug ?? '').trim();
  const slug = rawSlug.length > 0 ? rawSlug : suggestSlug(name);
  const slugCheck = validateSlug(slug);
  if (!slugCheck.valid) {
    errors.push(
      rawSlug.length > 0
        ? `Web address rejected: ${slugCheck.message}`
        : `Could not derive a valid web address from that name. Enter one manually.`,
    );
  }

  if (!EMAIL_PATTERN.test(input.ownerEmail.trim())) {
    errors.push('Owner email is not a valid address.');
  }

  if (input.ownerName.trim().length === 0) {
    errors.push('Owner name is required.');
  }

  return { valid: errors.length === 0, errors, slug };
}

/** One write the caller must perform, in order, inside a transaction. */
export type ProvisionStep =
  | { readonly kind: 'insert_business'; readonly data: Record<string, unknown> }
  | { readonly kind: 'insert_roles'; readonly roles: readonly { name: string; isPreset: true }[] }
  | {
      readonly kind: 'insert_role_permissions';
      /** Maps preset role name to its permission list. */
      readonly byRoleName: Readonly<Record<string, readonly string[]>>;
    }
  | {
      readonly kind: 'insert_owner_membership';
      readonly data: { readonly ownerEmail: string; readonly ownerName: string };
    }
  | { readonly kind: 'audit'; readonly action: string; readonly detail: Record<string, unknown> };

export interface ProvisionPlan {
  readonly slug: string;
  readonly steps: readonly ProvisionStep[];
}

/**
 * Build the provisioning plan.
 *
 * Throws on invalid input rather than returning a partial plan — a caller that
 * ignores validation must not be able to write half a business.
 */
export function planProvisioning(input: ProvisionBusinessInput): ProvisionPlan {
  const validation = validateProvisionInput(input);
  if (!validation.valid) {
    throw new Error(`Cannot provision: ${validation.errors.join(' ')}`);
  }

  const slug = validation.slug;

  // Every preset gets its permissions copied into a plain map. Doing this here
  // rather than in the caller means the permission set has exactly one source:
  // PRESET_ROLES in lib/permissions.ts.
  const byRoleName: Record<string, readonly string[]> = {};
  for (const preset of PRESET_ROLES) {
    byRoleName[preset.name] = [...preset.permissions];
  }

  return {
    slug,
    steps: [
      {
        kind: 'insert_business',
        data: {
          slug,
          name: input.name.trim(),
          // New businesses start `pending`, never `active`. Activation is a
          // deliberate second step so a half-configured business cannot take orders.
          status: 'pending',
          timezone: input.timezone ?? 'Africa/Lagos',
          currency: input.currency ?? 'NGN',
          // Path form is canonical at launch (FR-002a).
          canonical_kind: 'path',
          canonical_host: null,
        },
      },
      {
        kind: 'insert_roles',
        roles: PRESET_ROLES.map((r) => ({ name: r.name, isPreset: true as const })),
      },
      { kind: 'insert_role_permissions', byRoleName },
      {
        kind: 'insert_owner_membership',
        data: { ownerEmail: input.ownerEmail.trim().toLowerCase(), ownerName: input.ownerName.trim() },
      },
      {
        kind: 'audit',
        action: 'business.provisioned',
        detail: { slug, name: input.name.trim(), presetRoles: PRESET_ROLES.length },
      },
    ],
  };
}
