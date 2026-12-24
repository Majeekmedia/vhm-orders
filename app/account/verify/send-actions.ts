'use server';

/**
 * Send (or resend) the customer's email verification link.
 *
 * Signed-in only: the token is created for the signed-in user's own email, never for
 * an address supplied by the caller. One open link per email is enforced by a partial
 * unique index - a new request supersedes the old one, same as password reset.
 *
 * The account is usable while unverified, so this action is a nudge, not a gate; a
 * failure to send is reported honestly (`sent` false) rather than pretending.
 */

import { getSignedInUser } from '@/lib/auth';
import { getServiceClient } from '@/lib/supabase';
import {
  VERIFY_TTL_HOURS,
  buildVerifyUrl,
  generateVerifyToken,
  verifyExpiresAt,
} from '@/lib/email-verification';
import { notifyVerifyEmail } from '@/lib/email-notify';

export interface SendVerifyState {
  readonly status: 'idle' | 'sent' | 'already' | 'error';
  readonly message: string | null;
}

export async function sendVerifyEmailAction(
  _previous: SendVerifyState,
  _formData: FormData,
): Promise<SendVerifyState> {
  const user = await getSignedInUser();
  if (!user) return { status: 'error', message: 'Sign in to verify your email.' };

  if (user.emailConfirmedAt !== null && user.emailConfirmedAt !== '') {
    return { status: 'already', message: 'Your email is already verified.' };
  }

  const email = (user.email ?? '').trim().toLowerCase();
  if (email === '') {
    return { status: 'error', message: 'This account has no email address to verify.' };
  }

  const supabase = getServiceClient();

  // One open link per email: clear the previous one so a stale link stops working.
  const { error: clearError } = await supabase
    .from('email_verifications')
    .delete()
    .eq('email', email)
    .is('used_at', null);
  if (clearError) {
    console.error('[email-verify] could not clear previous', { code: clearError.code });
  }

  const token = generateVerifyToken();
  const { error: insertError } = await supabase.from('email_verifications').insert({
    email,
    token_hash: token.hash,
    expires_at: verifyExpiresAt(),
  });

  if (insertError) {
    console.error('[email-verify] insert failed', { code: insertError.code });
    return { status: 'error', message: 'Could not create a verification link. Please try again.' };
  }

  const sent = await notifyVerifyEmail({
    to: email,
    verifyLink: buildVerifyUrl(token.raw),
    expiresInHours: VERIFY_TTL_HOURS,
  });

  if (!sent.sent) {
    return {
      status: 'error',
      message: 'We could not send the email just now. Please try again in a moment.',
    };
  }

  return { status: 'sent', message: `We sent a verification link to ${email}. It is valid for ${VERIFY_TTL_HOURS} hours.` };
}
