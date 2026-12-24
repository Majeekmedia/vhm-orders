import type { Metadata } from 'next';
import Link from 'next/link';
import { isWellFormedVerifyToken } from '@/lib/email-verification';
import { AuthShell, AUTH_BRAND } from '@/app/auth-shell';
import { VerifyForm } from './verify-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verify your email - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = params.token ?? '';
  const valid = isWellFormedVerifyToken(token);

  return (
    <AuthShell
      title="Verify your email"
      subtitle={valid ? 'One click to confirm your email address.' : undefined}
      footer={
        <Link
          href="/account"
          style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}
        >
          Back to your account
        </Link>
      }
    >
      {valid ? (
        <VerifyForm token={token} />
      ) : (
        <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
          This verification link is not valid. Open your account page to send a new one.
        </p>
      )}
    </AuthShell>
  );
}
