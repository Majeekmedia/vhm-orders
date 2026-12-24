/**
 * Sign-in page.
 *
 * Public by necessity. If a session already exists the visitor is sent on, so a
 * signed-in user never sees a login form they do not need.
 *
 * ## The bug this fixed
 *
 * This used to redirect every signed-in visitor to `/admin`, hardcoded. `/admin`
 * requires MFA, so an admin who also owns a business was sent to the enrolment screen
 * and could not reach `/console` at all — a dead end that made the owner console
 * unreachable for the only account that existed.
 *
 * The destination now comes from `lib/landing.ts`, which is the same function the
 * sign-in action uses. One decision, one place.
 */

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { resolveLandingPageFor } from '@/lib/landing';
import { AuthShell, AUTH_BRAND } from '../auth-shell';
import { SignInForm } from './sign-in-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sign in — Village Headmaster Orders',
  // A login page must never be indexed or cached.
  robots: { index: false, follow: false },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ signedOut?: string }>;
}) {
  const params = await searchParams;
  const user = await getSignedInUser();

  /*
   * `?signedOut=1` is an explicit request to see the form, not to be bounced.
   *
   * Without it, a user who signs out and is returned here by a route that still has a
   * live cookie is redirected straight back — an unbreakable loop with no visible cause.
   * Treating the parameter as "show me the form" makes that recoverable.
   */
  if (user && params.signedOut !== '1') {
    redirect(await resolveLandingPageFor(user.id));
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to manage your business, your menu and your orders."
      footer={
        <>
          New to Village Headmaster Orders?{' '}
          <a href="/signup" style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}>
            Request your customer site
          </a>
        </>
      }
    >
      <SignInForm />

      <p style={{ margin: '1.125rem 0 0', fontSize: '0.8125rem', textAlign: 'center' }}>
        <a href="/forgot-password" style={{ color: AUTH_BRAND.inkMuted, textDecoration: 'underline' }}>
          Forgot your password?
        </a>
      </p>
    </AuthShell>
  );
}
