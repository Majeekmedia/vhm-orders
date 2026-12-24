/**
 * Complete a password reset.
 *
 * The token in the link is a credential, so all of the checks happen here with the
 * service role and the database, not in the browser:
 *
 *   * the token is well-formed and matches a stored digest
 *   * the reset has not been used and has not expired
 *   * the password meets the minimum length
 *
 * On success the token is marked used (single-use) and the password is set with
 * `auth.admin.updateUserById`. Nothing about the account is returned to the caller.
 */

'use server';

import { getServiceClient } from '@/lib/supabase';
import {
  MIN_PASSWORD_LENGTH,
  RESET_USABILITY_MESSAGE,
  checkResetUsability,
  hashResetToken,
  isWellFormedResetToken,
} from '@/lib/password-reset';

export interface ResetPasswordState {
  readonly status: 'idle' | 'done' | 'error';
  readonly message: string | null;
  /** Where to send the person next; a customer goes to the customer door (AC-6). */
  readonly destination?: '/login' | '/account/signin';
}

export async function completePasswordResetAction(
  rawToken: string,
  password: string,
  confirm: string,
): Promise<ResetPasswordState> {
  if (!isWellFormedResetToken(rawToken)) {
    return { status: 'error', message: 'This reset link is not valid. Request a new one.' };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      status: 'error',
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  if (password !== confirm) {
    return { status: 'error', message: 'The two passwords do not match.' };
  }

  const supabase = getServiceClient();
  const digest = hashResetToken(rawToken);

  const { data: reset, error: lookupError } = await supabase
    .from('password_resets')
    .select('id, email, expires_at, used_at')
    .eq('token_hash', digest)
    .maybeSingle<{ id: string; email: string; expires_at: string; used_at: string | null }>();

  if (lookupError) {
    console.error('[password-reset] lookup failed', { code: lookupError.code });
    return { status: 'error', message: 'Could not reset the password right now. Please try again.' };
  }

  if (!reset) {
    return { status: 'error', message: 'This reset link is not valid. Request a new one.' };
  }

  const usability = checkResetUsability(
    { usedAt: reset.used_at, expiresAt: reset.expires_at },
    new Date(),
  );
  if (usability !== 'usable') {
    return { status: 'error', message: RESET_USABILITY_MESSAGE[usability] };
  }

  // Find the account for the reset's email. A reset row with no account is treated
  // as an invalid link rather than an error, so nothing about the account is leaked.
  const { data: list } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const account = (list?.users ?? []).find(
    (user) => user.email?.toLowerCase() === reset.email.toLowerCase(),
  );

  if (!account) {
    return { status: 'error', message: 'This reset link is not valid. Request a new one.' };
  }

  /*
   * Mark the token used BEFORE setting the password.
   *
   * If the order were reversed, a failure between the two writes would leave a valid
   * link pointing at an already-changed password - a second use would succeed. Claiming
   * it first means the worst case is a spent link and an unchanged password, which the
   * user recovers from by requesting another link.
   */
  const { error: claimError } = await supabase
    .from('password_resets')
    .update({ used_at: new Date().toISOString() })
    .eq('id', reset.id)
    .is('used_at', null);
  if (claimError) {
    console.error('[password-reset] claim failed', { code: claimError.code });
    return { status: 'error', message: 'Could not reset the password right now. Please try again.' };
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(account.id, {
    password,
  });
  if (updateError) {
    console.error('[password-reset] password update failed', { code: updateError.code });
    return {
      status: 'error',
      message: 'Could not set the new password. Please try again or request a new link.',
    };
  }

  /*
   * AC-6: send the person back to their own door. A customer account has a `customers`
   * row and no membership; they sign in at /account/signin. Anyone else (staff, owner,
   * admin) keeps the staff sign-in. Unknown -> the staff door, which explains itself.
   */
  const { data: customerRow } = await supabase
    .from('customers')
    .select('id')
    .eq('user_id', account.id)
    .limit(1)
    .maybeSingle<{ id: string }>();

  return {
    status: 'done',
    message: 'Your password has been changed. You can sign in with your new password now.',
    destination: customerRow !== null ? '/account/signin' : '/login',
  };
}
