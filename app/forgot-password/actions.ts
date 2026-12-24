/**
 * Forgot-password action.
 *
 * Two rules, the same as sign-in:
 *
 * 1. **Never reveal whether an account exists.** A wrong-address request and a real
 *    one get the identical message. Anything else turns this form into a directory
 *    of who has an account on the platform.
 * 2. **Rate limited server-side**, per email and per IP, so the form cannot be used
 *    to flood a stranger's inbox.
 */

'use server';

import { headers } from 'next/headers';
import { getServiceClient } from '@/lib/supabase';
import { isRateLimited, recordFailedAttempt } from '@/lib/rate-limit';
import {
  RESET_TTL_MINUTES,
  RESET_REQUESTED_MESSAGE,
  buildResetUrl,
  generateResetToken,
  resetExpiresAt,
} from '@/lib/password-reset';
import { notifyPasswordReset } from '@/lib/email-notify';

export interface ForgotPasswordState {
  readonly status: 'idle' | 'sent' | 'error';
  readonly message: string | null;
}

const INVALID_EMAIL_MESSAGE = 'Enter the email address you signed up with.';

export async function requestPasswordResetAction(
  _previous: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();

  if (email === '' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: 'error', message: INVALID_EMAIL_MESSAGE };
  }

  const headerStore = await headers();
  const ip =
    headerStore.get('x-real-ip') ??
    headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown';

  const limit = await isRateLimited(email, ip);
  if (limit.limited) {
    // Telling a legitimate user to wait is fair and does not reveal existence.
    return {
      status: 'error',
      message: 'Too many attempts. Please wait a few minutes and try again.',
    };
  }

  const supabase = getServiceClient();

  /*
   * Find the account. Any failure - no such user, multiple matches, a lookup error -
   * returns the same "sent" message. The only observable difference is an email
   * arriving or not, which is the correct amount of information to give.
   */
  const { data: list } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const account = (list?.users ?? []).find((user) => user.email?.toLowerCase() === email);

  if (!account) {
    await recordFailedAttempt(email, ip);
    return { status: 'sent', message: RESET_REQUESTED_MESSAGE };
  }

  const token = generateResetToken();
  const expiresAt = resetExpiresAt();

  /*
   * One open reset per email, enforced by a partial unique index. Rather than
   * failing the insert, clear the previous open row first so a second request
   * supersedes the first link (and an old, possibly leaked link stops working).
   */
  const { error: clearError } = await supabase
    .from('password_resets')
    .delete()
    .eq('email', email)
    .is('used_at', null);
  if (clearError) {
    console.error('[password-reset] could not clear previous reset', { code: clearError.code });
  }

  const { error: insertError } = await supabase.from('password_resets').insert({
    email,
    token_hash: token.hash,
    expires_at: expiresAt,
  });

  if (insertError) {
    console.error('[password-reset] insert failed', { code: insertError.code });
    // Still the same message: whether the insert failed is not the caller's business.
    return { status: 'sent', message: RESET_REQUESTED_MESSAGE };
  }

  const resetLink = buildResetUrl(token.raw);
  const sent = await notifyPasswordReset({
    to: email,
    resetLink,
    expiresInMinutes: RESET_TTL_MINUTES,
  });
  if (!sent.sent) {
    console.error('[password-reset] email not sent', { reason: sent.error ?? 'unknown' });
    // The same message again. If mail is down, the user is told to check their inbox
    // and retry; the platform operator sees the error in the logs.
    return { status: 'sent', message: RESET_REQUESTED_MESSAGE };
  }

  return { status: 'sent', message: RESET_REQUESTED_MESSAGE };
}
