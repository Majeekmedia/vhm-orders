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
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        background: '#f8fafc',
        padding: '1.5rem',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '24rem',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '2rem',
        }}
      >
        <h1 style={{ margin: '0 0 0.25rem', fontSize: '1.25rem' }}>Village Headmaster Orders</h1>
        <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#475569' }}>
          Sign in to manage your business.
        </p>

        <SignInForm />

        <p style={{ margin: '1rem 0 0', fontSize: '0.8125rem' }}>
          <a href="/forgot-password" style={{ color: '#475569' }}>
            Forgot your password?
          </a>
        </p>

        <p style={{ margin: '1.5rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
          Powered by Village Headmaster
        </p>
      </div>
    </main>
  );
}
