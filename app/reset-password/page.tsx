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
import { AuthShell, AUTH_BRAND } from '../auth-shell';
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
    <AuthShell
      title="Choose a new password"
      subtitle={
        valid
          ? 'Pick a password of at least 12 characters. This link works once.'
          : undefined
      }
      footer={
        <span style={{ display: 'inline-flex', gap: '1rem' }}>
          <Link href="/login" style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}>
            Back to sign in
          </Link>
          <Link href="/forgot-password" style={{ color: AUTH_BRAND.inkMuted, textDecoration: 'none' }}>
            Request a new link
          </Link>
        </span>
      }
    >
      {valid ? (
        <ResetForm token={token} />
      ) : (
        <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
          This reset link is not valid. Request a new one from the sign-in page.
        </p>
      )}
    </AuthShell>
  );
}
