import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { resolveLandingPageFor } from '@/lib/landing';
import { AuthShell, AUTH_BRAND } from '@/app/auth-shell';
import { CustomerSigninForm } from './signin-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sign in to your account - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function CustomerSigninPage({
  searchParams,
}: {
  searchParams: Promise<{ signedOut?: string }>;
}) {
  const params = await searchParams;
  const user = await getSignedInUser();
  // `?signedOut=1` explicitly asks for the form; see the staff login page for why.
  if (user && params.signedOut !== '1') redirect(await resolveLandingPageFor(user.id));

  return (
    <AuthShell
      title="Sign in to your account"
      subtitle="See your past orders and manage the details we keep for you."
      footer={
        <>
          New here?{' '}
          <Link
            href="/account/signup"
            style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}
          >
            Create an account
          </Link>
        </>
      }
    >
      <CustomerSigninForm />
      <p style={{ margin: '1.125rem 0 0', fontSize: '0.8125rem', textAlign: 'center' }}>
        <a href="/forgot-password" style={{ color: AUTH_BRAND.inkMuted, textDecoration: 'underline' }}>
          Forgot your password?
        </a>
      </p>
    </AuthShell>
  );
}
