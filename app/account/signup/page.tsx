import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { resolveLandingPageFor } from '@/lib/landing';
import { AuthShell, AUTH_BRAND } from '@/app/auth-shell';
import { CustomerSignupForm } from './signup-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Create your account - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function CustomerSignupPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const user = await getSignedInUser();
  if (user) redirect(await resolveLandingPageFor(user.id));

  const params = await searchParams;
  const statusToken = typeof params.order === 'string' ? params.order : null;

  return (
    <AuthShell
      title="Create your account"
      subtitle="Keep your order history and save your details so checkout is quicker next time."
      footer={
        <>
          Already have an account?{' '}
          <Link
            href="/account/signin"
            style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}
          >
            Sign in
          </Link>
        </>
      }
    >
      {statusToken !== null && (
        <p style={{ margin: '0 0 1rem', fontSize: '0.8125rem', color: AUTH_BRAND.inkMuted }}>
          Create an account now and the order you just placed will be saved to it automatically.
        </p>
      )}
      <CustomerSignupForm statusToken={statusToken} />
    </AuthShell>
  );
}
