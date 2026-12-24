'use server';

/**
 * Consume an email-verification token.
 *
 * The token in the link is a credential, so all checks happen here with the service
 * role: well-formed, digest matches, unused, not expired. On success the token is
 * claimed (single use) BEFORE the account is marked confirmed, so a failure cannot
 * leave a reusable link.
 *
 * The person may be signed out when they click the email link on another device, so
 * the account is resolved from the stored email, not from a session - the token is the
 * proof.
 */

import { getServiceClient } from '@/lib/supabase';
import {
  VERIFY_USABILITY_MESSAGE,
  checkVerifyUsability,
  hashVerifyToken,
  isWellFormedVerifyToken,
} from '@/lib/email-verification';

export interface VerifyEmailState {
  readonly status: 'idle' | 'done' | 'error';
  readonly message: string | null;
}

export async function completeVerifyEmailAction(rawToken: string): Promise<VerifyEmailState> {
  if (!isWellFormedVerifyToken(rawToken)) {
    return { status: 'error', message: 'This verification link is not valid.' };
  }

  const supabase = getServiceClient();
  const digest = hashVerifyToken(rawToken);

  const { data: record, error: lookupError } = await supabase
    .from('email_verifications')
    .select('id, email, expires_at, used_at')
    .eq('token_hash', digest)
    .maybeSingle<{ id: string; email: string; expires_at: string; used_at: string | null }>();

  if (lookupError) {
    console.error('[email-verify] lookup failed', { code: lookupError.code });
    return { status: 'error', message: 'Could not verify the email right now. Please try again.' };
  }
  if (!record) {
    return { status: 'error', message: 'This verification link is not valid.' };
  }

  const usability = checkVerifyUsability({ usedAt: record.used_at, expiresAt: record.expires_at });
  if (usability !== 'usable') {
    return { status: 'error', message: VERIFY_USABILITY_MESSAGE[usability] };
  }

  // Claim it before confirming, so a failed confirmation cannot leave a live link.
  const { error: claimError } = await supabase
    .from('email_verifications')
    .update({ used_at: new Date().toISOString() })
    .eq('id', record.id)
    .is('used_at', null);
  if (claimError) {
    console.error('[email-verify] claim failed', { code: claimError.code });
    return { status: 'error', message: 'Could not verify the email right now. Please try again.' };
  }

  // Find the account by the stored email - the link holder need not be signed in.
  const { data: list } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const account = (list?.users ?? []).find(
    (user) => user.email?.toLowerCase() === record.email.toLowerCase(),
  );
  if (!account) {
    return { status: 'error', message: 'This verification link is not valid.' };
  }

  /*
   * Mark the email verified in `app_metadata`, the server-only flag the dashboard
   * reads. The auth user is already confirmed-for-signin (created that way so the
   * account is usable immediately); this is the real verification state.
   */
  const { error: updateError } = await supabase.auth.admin.updateUserById(account.id, {
    app_metadata: { ...(account.app_metadata ?? {}), email_verified: true },
  });
  if (updateError) {
    console.error('[email-verify] confirm failed', { code: updateError.code });
    return { status: 'error', message: 'Could not verify the email right now. Please try again.' };
  }

  return { status: 'done', message: 'Your email is verified. Thank you.' };
}
