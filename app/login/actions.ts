/**
 * Sign-in (NFR-002).
 *
 * Two rules govern this file:
 *
 * 1. **The error message never says whether an account exists.** "No account with
 *    that email" turns a login form into a user-enumeration oracle. Every failure
 *    reads the same.
 * 2. **Rate limiting happens server-side**, not in the browser, and counts per
 *    email *and* per IP. Without it the form is a credential-stuffing target.
 *
 * Limiting is applied before the auth call, so a wrong password costs an attacker an
 * attempt even when the password check itself would be slow.
 */

'use server';

import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { getServerClient } from '@/lib/supabase';
import { recordFailedAttempt, clearAttempts, isRateLimited } from '@/lib/rate-limit';

export interface SignInState {
  readonly error: string | null;
}

/** The single message every failure returns. Do not vary it per cause. */
const GENERIC_ERROR = 'Email or password is incorrect.';

export async function signInAction(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '');

  // Cheap validation before touching the database or the auth server.
  if (email === '' || password === '') {
    return { error: GENERIC_ERROR };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: GENERIC_ERROR };
  }

  // The IP comes from a header Vercel sets. Trusting an arbitrary client-supplied
  // value would let an attacker rotate it and defeat the limit entirely.
  const headerStore = await headers();
  const ip =
    headerStore.get('x-real-ip') ??
    headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown';

  const limit = await isRateLimited(email, ip);
  if (limit.limited) {
    // A rate-limited response is deliberately distinct: telling a legitimate user
    // to wait is more useful than pretending their password is wrong, and it does
    // not reveal whether the account exists.
    return { error: 'Too many attempts. Please wait a few minutes and try again.' };
  }

  const supabase = await getServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    await recordFailedAttempt(email, ip);
    return { error: GENERIC_ERROR };
  }

  await clearAttempts(email, ip);

  // Staff land on the console; a tenant-scoped user is redirected by the console
  // itself once their membership is known. `redirect` throws, so nothing after it
  // runs — that is intended.
  redirect('/admin');
}
