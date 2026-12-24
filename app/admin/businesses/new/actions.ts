/**
 * Super-admin provisioning form (FR-001, AC-007).
 *
 * This is the screen that makes AC-007 true: a business created from the browser,
 * without shell access and without touching the database.
 *
 * The guard is the strictest in the app — session, platform grant, **and** aal2 —
 * because provisioning can create a business that takes real money.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { provisionBusiness } from '@/lib/provision-business';
import { initialProvisionState } from './state';

export interface ProvisionFormState {
  readonly status: 'idle' | 'created' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
  /** Set on success so the admin can be shown a link to the new tenant. */
  readonly createdSlug: string | null;
  readonly createdBusinessId: string | null;
  readonly createdOwnerAccount: boolean;
  /**
   * Copyable invitation link for the owner to set their password (client decision
   * 2026-12-24). Null when the owner already had an account or the invite failed.
   */
  readonly ownerInviteLink: string | null;
}

/* `initialProvisionState` lives in ./state.ts - a `'use server'` module may only
 * export async functions, so the const cannot be exported from here (a client
 * importing it would receive a function reference, not the value). */

export async function provisionFormAction(
  _previous: ProvisionFormState,
  formData: FormData,
): Promise<ProvisionFormState> {
  /*
   * The guard is repeated here even though the page already checked it.
   *
   * A server action is a public HTTP endpoint. The page-level guard protects the
   * *rendering* of the form; it does not protect the action, which can be invoked
   * directly by anyone who knows its id. Re-checking is the difference between a
   * protected form and a protected operation.
   */
  const user = await getSignedInUser();
  if (!user) return { ...initialProvisionState, status: 'error', message: 'Not signed in.' };

  const actor = await getPlatformActor();
  if (!actor) return { ...initialProvisionState, status: 'error', message: 'Not permitted.' };

  const assurance = await getAssuranceState();
  if (mfaApplies(assurance) && !isAssuranceSatisfied(assurance)) {
    return {
      ...initialProvisionState,
      status: 'error',
      message: 'Two-factor authentication is required for this action. Please sign in again.',
    };
  }

  const result = await provisionBusiness({
    name: String(formData.get('name') ?? ''),
    slug: String(formData.get('slug') ?? ''),
    ownerEmail: String(formData.get('ownerEmail') ?? ''),
    ownerName: String(formData.get('ownerName') ?? ''),
    actorId: actor.userId,
  });

  if (!result.ok) {
    return {
      status: 'error',
      message: result.message,
      fieldErrors: result.fieldErrors,
      createdSlug: null,
      createdBusinessId: null,
      createdOwnerAccount: false,
      ownerInviteLink: null,
    };
  }

  // The platform console lists businesses, so it must not show a stale list.
  revalidatePath('/admin');

  return {
    status: 'created',
    message: result.createdOwnerAccount
      ? `Created. Send the owner the invitation link below so they can set their password.`
      : `Created. The owner already had an account, so they can sign in now.`,
    fieldErrors: {},
    createdSlug: result.slug,
    createdBusinessId: result.businessId,
    createdOwnerAccount: result.createdOwnerAccount,
    ownerInviteLink: result.ownerInviteLink,
  };
}
