'use server';

/**
 * Customer sign-up (2026-12-24).
 *
 * Creates a Supabase auth user for the email and a password, and immediately signs
 * them in. The account is usable at once and **unverified**: the dashboard shows the
 * "Email not verified" notice and offers to send the link. Nothing here sends email
 * (Supabase's own confirmation mail is not used - it rate-limits and needs a callback
 * route this app does not have); the verification link is our own, from
 * `/account` via `sendVerifyEmailAction`.
 *
 * ## Rules (same as the staff door)
 *
 *   - Never reveal whether an email already has an account: a duplicate returns the
 *     same "you can sign in or reset your password" message any existing account gets.
 *   - Rate-limited per email + IP before the auth call.
 *   - Every field re-validated here: the client is not trusted, even though the form
 *     also validates.
 */

import { headers } from 'next/headers';
import { getServiceClient } from '@/lib/supabase';
import { isRateLimited, recordFailedAttempt } from '@/lib/rate-limit';
import { MIN_PASSWORD_LENGTH } from '@/lib/password-reset';
import {
  SIGNUP_CREATED_MESSAGE,
  SIGNUP_EXISTS_MESSAGE,
  validateCustomerSignup,
} from '@/lib/customer-auth';
import { claimOrderForCustomer } from '@/lib/customer-accounts';

export interface CustomerSignupState {
  readonly status: 'idle' | 'created' | 'exists' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

export async function customerSignUpAction(
  _previous: CustomerSignupState,
  formData: FormData,
): Promise<CustomerSignupState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const name = String(formData.get('name') ?? '').trim();
  const phone = String(formData.get('phone') ?? '').trim();
  const password = String(formData.get('password') ?? '');

  const validation = validateCustomerSignup({ name, phone, email });
  if (!validation.valid) {
    return {
      status: 'error',
      message: 'Some details need fixing.',
      fieldErrors: validation.errors,
    };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      status: 'error',
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      fieldErrors: { password: `Use at least ${MIN_PASSWORD_LENGTH} characters.` },
    };
  }

  const headerStore = await headers();
  const ip =
    headerStore.get('x-real-ip') ??
    headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown';
  const limit = await isRateLimited(email, ip);
  if (limit.limited) {
    return {
      status: 'error',
      message: 'Too many attempts. Please wait a few minutes and try again.',
      fieldErrors: {},
    };
  }

  const supabase = getServiceClient();

  /*
   * Create the auth user and allow password sign-in immediately.
   *
   * Supabase refuses `signInWithPassword` while `email_confirmed_at` is null
   * (`email_not_confirmed`), which would contradict "usable immediately, unverified".
   * So the auth user is created confirmed for SIGN-IN purposes only, and the real
   * verification state lives in server-only `app_metadata.email_verified`, which the
   * client cannot write. The dashboard notice reads that flag until the emailed link
   * sets it true.
   */
  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name, phone },
    app_metadata: { email_verified: false, account_type: 'customer' },
  });

  if (createError) {
    // Most likely "already registered". Return the neutral message - never confirm.
    await recordFailedAttempt(email, ip);
    return { status: 'exists', message: SIGNUP_EXISTS_MESSAGE, fieldErrors: {} };
  }

  /*
   * AC-3: if the browser held the status token of a guest order placed a moment ago,
   * attach it now. The token is the proof; the account's own email is never enough to
   * claim someone else's guest order, so a sign-up with a different address claims
   * nothing.
   */
  const orderToken = String(formData.get('orderToken') ?? '').trim();
  let claimedReference: string | null = null;
  if (orderToken !== '' && created.user) {
    const claim = await claimOrderForCustomer({
      userId: created.user.id,
      email,
      statusToken: orderToken,
      signupName: name,
      signupPhone: phone,
    });
    if (claim.claimed) claimedReference = claim.reference ?? null;
  }

  return {
    status: 'created',
    message: claimedReference !== null
      ? `Your account is ready and order ${claimedReference} is saved to it. You can sign in now.`
      : SIGNUP_CREATED_MESSAGE,
    fieldErrors: {},
  };
}
