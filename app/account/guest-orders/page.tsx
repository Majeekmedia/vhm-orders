import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell, AUTH_BRAND } from '@/app/auth-shell';
import { GuestOrdersView } from './guest-orders-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your orders on this device - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default function GuestOrdersPage() {
  return (
    <AuthShell
      title="Your orders on this device"
      subtitle="Orders you placed without an account are remembered here for 6 hours."
      footer={
        <>
          Want them kept for good?{' '}
          <Link
            href="/account/signup"
            style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}
          >
            Create an account
          </Link>
        </>
      }
    >
      <GuestOrdersView />
    </AuthShell>
  );
}
