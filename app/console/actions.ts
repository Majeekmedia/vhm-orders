/**
 * Switch the active business in the console (FR-057).
 *
 * The only thing this action writes is a cookie naming a business the user is
 * **already a member of**. The submitted id is treated as a claim, not a fact:
 * it is validated against the user's memberships before anything is stored.
 *
 * A forged POST here selects a business the caller does not belong to, which fails
 * the membership lookup and is rejected — no error detail, just a redirect back.
 * The cookie is therefore a *preference*, never an authorisation.
 */

'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { getServiceClient } from '@/lib/supabase';
import { ACTIVE_BUSINESS_COOKIE } from '@/lib/console-context';

export async function switchBusinessAction(formData: FormData): Promise<void> {
  const user = await getSignedInUser();
  if (!user) redirect('/login');

  const requested = String(formData.get('businessId') ?? '').trim();
  // Cheap shape check first; a uuid either matches a membership or it does not.
  if (!/^[0-9a-f-]{36}$/i.test(requested)) redirect('/console');

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('business_members')
    .select('business_id')
    .eq('user_id', user.id)
    .eq('business_id', requested)
    .eq('status', 'active')
    .maybeSingle();

  // Unknown id, not a member, or a lookup failure — all the same outcome: ignore it
  // and return to whatever business is already active.
  if (error || !data) redirect('/console');

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_BUSINESS_COOKIE, requested, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    // Lax, not Strict: the console is reached by top-level navigation from other
    // pages, and Strict would drop the cookie on the first hop.
    sameSite: 'lax',
    path: '/console',
    // Long enough to be useful, short enough that a stale choice expires.
    maxAge: 60 * 60 * 24 * 30,
  });

  redirect('/console');
}
