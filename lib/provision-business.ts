/**
 * Provisioning executor (FR-001, FR-041, AC-007).
 *
 * `lib/provisioning.ts` builds the **plan**. This module runs it. Keeping them apart
 * means the decision is unit-tested without a database while the I/O lives in one
 * place used by both the admin form and the CLI script — so the two cannot drift.
 *
 * ## Why a compensating rollback instead of a transaction
 *
 * The ideal is one Postgres transaction: create business + roles + permissions +
 * owner, commit or roll back as a unit. The Supabase JS client cannot do that —
 * each `.insert()` is its own request, so a failure at step 4 would leave a business
 * with roles but no owner: unadministrable, and worse than nothing.
 *
 * A Postgres function would fix it properly, and that is the right long-term answer.
 * Until then, every failure path explicitly deletes what this run created, in reverse
 * order. Roles and permissions cascade from the business row, so deleting the
 * business is the single cleanup — but it is only safe because the rollback deletes
 * **the business this run created**, identified by the id returned from step 1.
 *
 * ## Why the owner's auth user may be created here
 *
 * Provisioning needs a real `auth.users` row for the owner because
 * `business_members.user_id` references it. If the email already has an account, that
 * account is reused — a person must be able to own two businesses from one login.
 * If it does not, an account is created with a password reset link emailed by
 * Supabase, never a password we invent and store.
 */

import { getServiceClient } from './supabase';
import { PRESET_ROLES } from './permissions';
import { planProvisioning, validateProvisionInput } from './provisioning';
import { readBranding, type BrandingDraft } from './branding';
import {
  buildInvitationUrl,
  expiresAt,
  generateInvitationToken,
  INVITATION_TTL_DAYS,
} from './invitations';
import { notifyInvitation } from './email-notify';

/** The name the owner sees as "who invited me" in the owner invitation email. */
const PLATFORM_NAME = 'Village Headmaster';

export interface ProvisionRequest {
  readonly name: string;
  readonly slug: string;
  readonly ownerEmail: string;
  readonly ownerName: string;
  readonly timezone?: string;
  readonly currency?: string;
  readonly actorId: string;
}

export type ProvisionFailure =
  | 'invalid_input'
  | 'slug_taken'
  | 'owner_user_failed'
  | 'business_write_failed'
  | 'roles_write_failed'
  | 'permissions_write_failed'
  | 'owner_membership_failed'
  | 'unknown';

export type ProvisionResult =
  | {
      readonly ok: true;
      readonly businessId: string;
      readonly slug: string;
      /** True when a new auth account was created for the owner. */
      readonly createdOwnerAccount: boolean;
      readonly rolesCreated: number;
      readonly permissionsCreated: number;
      /**
       * A copyable invitation link for the owner to set their password (client
       * decision 2026-12-24). Null when the owner already had an account (they can just
       * sign in) or when creating the invitation failed.
       */
      readonly ownerInviteLink: string | null;
    }
  | {
      readonly ok: false;
      readonly reason: ProvisionFailure;
      readonly message: string;
      readonly fieldErrors: Readonly<Record<string, string>>;
    };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Turn the plan's camelCase permission map into rows for one business's roles. */
function buildPermissionRows(
  roles: readonly { id: string; name: string }[],
): { role_id: string; permission: string }[] {
  const rows: { role_id: string; permission: string }[] = [];
  for (const role of roles) {
    const preset = PRESET_ROLES.find((candidate) => candidate.name === role.name);
    if (!preset) continue;
    for (const permission of preset.permissions) {
      rows.push({ role_id: role.id, permission });
    }
  }
  return rows;
}

/**
 * Run provisioning end to end.
 *
 * Returns a result rather than throwing, because every caller is a form or a script
 * that must report *why* nothing happened. An exception here would become a 500 and
 * lose the reason.
 */
export async function provisionBusiness(request: ProvisionRequest): Promise<ProvisionResult> {
  const validation = validateProvisionInput(request);
  if (!validation.valid) {
    return {
      ok: false,
      reason: 'invalid_input',
      message: 'Some details need fixing.',
      fieldErrors: fieldErrorsFrom(validation.errors),
    };
  }

  const supabase = getServiceClient();

  // ── Slug availability, checked before anything is written ─────────────────
  // The unique index would also catch this, but catching it first gives the admin a
  // field-level message instead of a database error string.
  const { data: existing, error: slugError } = await supabase
    .from('businesses')
    .select('id')
    .eq('slug', validation.slug)
    .maybeSingle<{ id: string }>();

  if (slugError) {
    console.error('[provision] slug lookup failed', { code: slugError.code });
    return {
      ok: false,
      reason: 'unknown',
      message: 'Could not check whether that web address is free. Please try again.',
      fieldErrors: {},
    };
  }

  if (existing) {
    return {
      ok: false,
      reason: 'slug_taken',
      message: `The web address /${validation.slug} is already in use.`,
      fieldErrors: { slug: `/${validation.slug} is already taken. Choose another.` },
    };
  }

  // ── Owner account ────────────────────────────────────────────────────────
  const ownerAccount = await resolveOwnerAccount(request.ownerEmail);
  if (!ownerAccount.ok) {
    return {
      ok: false,
      reason: 'owner_user_failed',
      message: ownerAccount.message,
      fieldErrors: { ownerEmail: ownerAccount.message },
    };
  }

  // ── Plan ─────────────────────────────────────────────────────────────────
  const plan = planProvisioning(request);
  const businessStep = plan.steps.find((step) => step.kind === 'insert_business');
  if (!businessStep || businessStep.kind !== 'insert_business') {
    return { ok: false, reason: 'unknown', message: 'Provisioning plan is invalid.', fieldErrors: {} };
  }

  // ── Business ─────────────────────────────────────────────────────────────
  const { data: business, error: businessError } = await supabase
    .from('businesses')
    .insert(businessStep.data)
    .select('id')
    .single<{ id: string }>();

  if (businessError || !business) {
    console.error('[provision] business insert failed', { code: businessError?.code });
    return {
      ok: false,
      reason: 'business_write_failed',
      message: 'Could not create the business. Nothing was saved.',
      fieldErrors: {},
    };
  }

  /**
   * Every path below this line must roll back `business.id` on failure.
   *
   * Roles, role_permissions and business_members all cascade from the business row,
   * so deleting it removes everything this run created. Deleting by this exact id —
   * never by slug — means a concurrent provisioning of a different business cannot
   * be caught in the blast radius.
   */
  const rollback = async (label: string) => {
    const { error } = await supabase.from('businesses').delete().eq('id', business.id);
    if (error) {
      // Loud, because this leaves an orphan business and needs a human.
      console.error('[provision] ROLLBACK FAILED — orphan business left behind', {
        businessId: business.id,
        slug: validation.slug,
        step: label,
        code: error.code,
      });
    }
  };

  // ── Roles ────────────────────────────────────────────────────────────────
  const { data: roles, error: rolesError } = await supabase
    .from('roles')
    .insert(
      PRESET_ROLES.map((preset) => ({
        business_id: business.id,
        name: preset.name,
        // Plan is camelCase, column is snake_case: mapped at the DB boundary so the
        // pure plan module never learns database naming.
        is_preset: true,
      })),
    )
    .select('id, name');

  if (rolesError || !roles) {
    console.error('[provision] roles insert failed', { code: rolesError?.code });
    await rollback('roles');
    return {
      ok: false,
      reason: 'roles_write_failed',
      message: 'Could not create the default roles. Nothing was saved.',
      fieldErrors: {},
    };
  }

  // ── Permissions ──────────────────────────────────────────────────────────
  const permissionRows = buildPermissionRows(roles as { id: string; name: string }[]);
  const { error: permissionsError } = await supabase
    .from('role_permissions')
    .insert(permissionRows);

  if (permissionsError) {
    console.error('[provision] permissions insert failed', { code: permissionsError.code });
    await rollback('permissions');
    return {
      ok: false,
      reason: 'permissions_write_failed',
      message: 'Could not attach permissions to the default roles. Nothing was saved.',
      fieldErrors: {},
    };
  }

  // ── Owner membership ─────────────────────────────────────────────────────
  const managerRole = (roles as { id: string; name: string }[]).find(
    (role) => role.name === 'Manager',
  );
  if (!managerRole) {
    await rollback('owner_membership');
    return {
      ok: false,
      reason: 'roles_write_failed',
      message: 'The Manager preset is missing, so the owner could not be assigned. Nothing was saved.',
      fieldErrors: {},
    };
  }

  const { error: memberError } = await supabase.from('business_members').insert({
    business_id: business.id,
    user_id: ownerAccount.userId,
    role_id: managerRole.id,
    display_name: request.ownerName.trim(),
    status: 'active',
    is_owner: true,
  });

  if (memberError) {
    console.error('[provision] owner membership insert failed', { code: memberError.code });
    await rollback('owner_membership');
    return {
      ok: false,
      reason: 'owner_membership_failed',
      message: 'Could not make that person the owner. Nothing was saved.',
      fieldErrors: {},
    };
  }

  // ── Preparation stations (M3) ────────────────────────────────────────────
  // Seeded here rather than lazily by the menu screen, so a business is never in a
  // state where it has items but nowhere to route them. Failure is logged but does
  // not roll back: an item without a station is still sellable, and the menu screen
  // warns about the gap explicitly.
  const { error: stationsError } = await supabase.rpc('seed_default_stations', {
    target_business: business.id,
  });
  if (stationsError) {
    console.error('[provision] station seed failed', { code: stationsError.code });
  }

  // ── Audit ────────────────────────────────────────────────────────────────
  // Written last, and a failure here does not roll back: the business exists and is
  // usable. Losing the audit line is bad; destroying a valid business to protect it
  // would be worse.
  const { error: auditError } = await supabase.from('audit_log').insert({
    actor_id: request.actorId,
    business_id: business.id,
    action: 'business.provisioned',
    entity: 'business',
    entity_id: business.id,
    after: {
      slug: validation.slug,
      name: request.name.trim(),
      ownerEmail: request.ownerEmail,
      roles: roles.length,
      permissions: permissionRows.length,
    },
  });

  if (auditError) {
    console.error('[provision] audit write failed', { code: auditError.code });
  }

  /*
   * Client decision 2026-12-24: hand the owner a REAL way to set their password.
   *
   * Before this, a newly created owner account had no password and nothing sent, so the
   * owner could never sign in without a manual reset. We reuse the staff invitation
   * flow (a token row, hashed, shown once as a copyable link) but mark it `is_owner`
   * so accepting it makes the invitee the owner, not plain staff.
   *
   * Only when a NEW account was created: an owner who already had an account simply
   * signs in with their existing password.
   */
  let ownerInviteLink: string | null = null;
  if (ownerAccount.created) {
    const token = generateInvitationToken();
    const { error: inviteError } = await supabase.from('invitations').insert({
      business_id: business.id,
      email: request.ownerEmail.trim().toLowerCase(),
      display_name: request.ownerName.trim(),
      role_id: managerRole.id,
      token_hash: token.hash,
      status: 'pending',
      invited_by: request.actorId,
      expires_at: expiresAt(),
      is_owner: true,
    });
    if (inviteError) {
      // Not fatal: the business exists and the owner membership is set. The admin can
      // re-invite from the staff screen or a super-admin can reset the password.
      console.error('[provision] owner invitation failed', { code: inviteError.code });
    } else {
      ownerInviteLink = buildInvitationUrl(token.raw);

      /*
       * Email the invitation as well as returning the link. The link is still shown on
       * screen (mail can be delayed, filtered or not configured yet), but the owner
       * should not depend on someone forwarding it by hand.
       *
       * Best effort: a send failure must not fail provisioning, which is already done.
       */
      const sent = await notifyInvitation({
        to: request.ownerEmail.trim().toLowerCase(),
        businessName: request.name.trim(),
        roleName: 'Owner',
        inviterName: PLATFORM_NAME,
        inviteLink: ownerInviteLink,
        expiresInDays: INVITATION_TTL_DAYS,
        asOwner: true,
      });
      if (!sent.sent) {
        console.error('[provision] owner invitation email not sent', {
          reason: sent.error ?? 'unknown',
        });
      }
    }
  }

  return {
    ok: true,
    businessId: business.id,
    slug: validation.slug,
    createdOwnerAccount: ownerAccount.created,
    rolesCreated: roles.length,
    permissionsCreated: permissionRows.length,
    ownerInviteLink,
  };
}

/**
 * Find or create the owner's auth user.
 *
 * Reuses an existing account by email so one person can own several businesses with
 * one login. A new account is created **unconfirmed with no password** — Supabase
 * sends the invitation mail, and the owner sets their own password. We never invent
 * a password, because an invented password is one that must be transmitted and
 * stored somewhere, and that is the start of a credential leak.
 */
async function resolveOwnerAccount(
  email: string,
): Promise<
  | { ok: true; userId: string; created: boolean }
  | { ok: false; message: string }
> {
  const supabase = getServiceClient();
  const normalised = email.trim().toLowerCase();

  if (!EMAIL_PATTERN.test(normalised)) {
    return { ok: false, message: 'Owner email is not a valid address.' };
  }

  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email: normalised,
    email_confirm: false,
    // No password. The owner receives an invitation and chooses their own.
  });

  if (!createError && created.user) {
    return { ok: true, userId: created.user.id, created: true };
  }

  /*
   * The account already exists. Supabase reports this as a 422 with a message about
   * the email; rather than parse the message, list users and match by email. This is
   * a small platform and provisioning is a rare, deliberate act, so a paginated scan
   * is acceptable and avoids depending on an error string that could change.
   */
  const { data: list, error: listError } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });

  if (listError) {
    console.error('[provision] user list failed', { code: listError.code });
    return {
      ok: false,
      message: 'Could not look up the owner account. Please try again.',
    };
  }

  const match = list.users.find((user) => user.email?.toLowerCase() === normalised);
  if (match) return { ok: true, userId: match.id, created: false };

  // Neither created nor found: report the original failure rather than guessing.
  console.error('[provision] owner account unavailable', { code: createError?.code });
  return {
    ok: false,
    message: 'Could not create or find an account for that email. Please try again.',
  };
}

/** Best-effort mapping of validation messages to the field they concern. */
function fieldErrorsFrom(errors: readonly string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const error of errors) {
    if (/business name/i.test(error)) map['name'] = error;
    else if (/web address/i.test(error)) map['slug'] = error;
    else if (/owner email/i.test(error)) map['ownerEmail'] = error;
    else if (/owner name/i.test(error)) map['ownerName'] = error;
    else map['form'] = error;
  }
  return map;
}

/**
 * Initial branding for a business created through the form.
 *
 * Deliberately empty: the owner picks their own colours. A platform-chosen palette
 * would be a decision the client did not make, and every business would look the
 * same on day one.
 */
export function initialBranding(): BrandingDraft {
  return readBranding({});
}
