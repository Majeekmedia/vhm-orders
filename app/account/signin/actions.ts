'use server';

/**
 * Customer sign-in (2026-12-24).
 *
 * Same shape as the staff door (`app/login/actions.ts`): one generic error for every
 * failure so the form cannot be used to find accounts, and rate limiting before the
 * auth call. What differs is only the destination on success - `resolveLandingPageFor`
 * decides, so a customer goes to `/account`, a business member to `/console`, an
 * admin to `/admin`. One account pool, one destination rule.
 */

import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { getServerClient } from '@/lib/supabase';
import { resolveLandingPageFor } from '@/lib/landing';
import { recordFailedAttempt, clearAttempts, isRateLimited } from '@/lib/rate-limit';
import { CUSTOMER_SIGNIN_ERROR, isPlausibleEmail } from '@/lib/customer-auth';

export interface CustomerSigninState {
  readonly error: string | null;
}

export async function customerSignInAction(
  _previous: CustomerSigninState,
  formData: FormData,
): Promise<CustomerSigninState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '');

  if (email === '' || password === '' || !isPlausibleEmail(email)) {
    return { error: CUSTOMER_SIGNIN_ERROR };
  }

  const headerStore = await headers();
  const ip =
    headerStore.get('x-real-ip') ??
    headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown';

  const limit = await isRateLimited(email, ip);
  if (limit.limited) {
    return { error: 'Too many attempts. Please wait a few minutes and try again.' };
  }

  const supabase = await getServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    await recordFailedAttempt(email, ip);
    return { error: CUSTOMER_SIGNIN_ERROR };
  }

  await clearAttempts(email, ip);

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect('/account/signin');

  redirect(await resolveLandingPageFor(auth.user.id));
}
