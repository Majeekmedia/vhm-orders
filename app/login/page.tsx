/**
 * Sign-in page.
 *
 * Public by necessity. If a session already exists the visitor is sent on, so a
 * signed-in user never sees a login form they do not need.
 */

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { SignInForm } from './sign-in-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sign in — Village Headmaster Orders',
  // A login page must never be indexed or cached.
  robots: { index: false, follow: false },
};

export default async function LoginPage() {
  const user = await getSignedInUser();
  if (user) redirect('/admin');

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

        <p style={{ margin: '1.5rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
          Powered by Village Headmaster
        </p>
      </div>
    </main>
  );
}
