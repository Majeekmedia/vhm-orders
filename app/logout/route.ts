/**
 * Sign out.
 *
 * ## Why this exists now
 *
 * Without it, a signed-in user who reached a page they could not use had no way back to
 * the login form: `/login` redirected them onward, and no route cleared the session.
 * That made the MFA dead-end unrecoverable from the browser.
 *
 * A POST, not a GET. A GET sign-out can be triggered by any image tag or prefetch on
 * any page, which is the classic "log the user out at will" nuisance — harmless in
 * isolation, but it also means a link in an email can sign someone out silently.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { getServerClient } from '@/lib/supabase';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabase = await getServerClient();

  /*
   * Sign out, but never fail the request if it errors.
   *
   * A user asking to leave must be able to leave. If Supabase is unreachable, the right
   * behaviour is still to send them to the login page — the cookie will fail
   * verification on the next request anyway, which is the same outcome.
   */
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error('[auth] sign-out failed', { code: error.name });
  }

  // `signedOut=1` tells the login page to show the form even if a cookie survives.
  return NextResponse.redirect(new URL('/login?signedOut=1', request.url), 303);
}

/** A GET is not a sign-out; send the browser to the login page instead. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return NextResponse.redirect(new URL('/login?signedOut=1', request.url), 303);
}
