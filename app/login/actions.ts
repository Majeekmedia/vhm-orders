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
import { getServerClient, getServiceClient } from '@/lib/supabase';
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

  /*
   * Where to send them.
   *
   * A platform admin belongs at `/admin`; a business owner or manager belongs at
   * `/console`. The decision is made here, from the database, so the user is not
   * bounced through a page that 404s at them first.
   *
   * Order matters: platform admin is checked first because a VHM staff member may
   * also hold a business membership, and the platform console is the higher-privilege
   * surface they signed in for.
   *
   * `redirect` throws, so nothing after it runs — that is intended.
   */
  const destination = await resolveLandingPage();
  redirect(destination);
}

/**
 * Decide where a freshly signed-in user should land.
 *
 * Platform admin is checked first, because a VHM staff member may also hold a
 * business membership and the platform console is the higher-privilege surface they
 * signed in for.
 *
 * Everyone else goes to `/console`. That page distinguishes "signed in but no
 * business yet" from "not signed in", so a new staff member sees an explanation
 * rather than a 404.
 */
async function resolveLandingPage(): Promise<string> {
  const supabase = await getServerClient();

  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  // Should be unreachable: sign-in succeeded a moment ago.
  if (!userId) return '/login';

  // Service client: RLS would hide the row needed to make this decision.
  const admin = getServiceClient();

  const { data: platformAdmin } = await admin
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  return platformAdmin ? '/admin' : '/console';
}
