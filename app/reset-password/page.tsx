/**
 * Reset-password page.
 *
 * Reads the token from the query string (never from a path segment, so it does not
 * end up in server access logs), then offers a form to set a new password. The
 * checks and the write happen in the server action; this page only renders.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { isWellFormedResetToken } from '@/lib/password-reset';
import { ResetForm } from './reset-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Choose a new password - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = params.token ?? '';
  const valid = isWellFormedResetToken(token);

  return (
    <main
      style={{
        minHeight: '100svh',
        display: 'grid',
        placeItems: 'center',
        background: '#f8fafc',
        padding: '1.5rem',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '26rem',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '2rem',
        }}
      >
        <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem', color: '#0f172a' }}>
          Choose a new password
        </h1>

        {valid ? (
          <>
            <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#64748b' }}>
              Pick a password of at least 12 characters. This link works once.
            </p>
            <ResetForm token={token} />
          </>
        ) : (
          <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#475569' }}>
            This reset link is not valid. Request a new one from the sign-in page.
          </p>
        )}

        <p style={{ margin: '1.5rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
          <Link href="/login" style={{ color: '#64748b' }}>
            Back to sign in
          </Link>
          {'  '}
          <Link href="/forgot-password" style={{ color: '#64748b' }}>
            Request a new link
          </Link>
        </p>
      </div>
    </main>
  );
}
