/**
 * Public signup request page (FR-005).
 *
 * Describes the platform and captures a request to join. It is deliberately a
 * request, not a signup: submitting does not create a business, a user or a slug.
 * The super admin reviews the queue in `/admin` and approves (FR-006), which is
 * what provisions a business.
 *
 * Public route: no session required. The proxy routes `/signup` on the auth
 * surface so it is reachable while signed out and cannot be claimed by a tenant
 * slug (it is reserved).
 */

import type { Metadata } from 'next';
import { AuthShell, AUTH_BRAND } from '../auth-shell';
import { SignupForm } from './signup-form';

export const metadata: Metadata = {
  title: 'Get your business online - Village Headmaster Orders',
  description:
    'QR ordering for restaurants, bars, hotels and courts. Tell us about your business and we will set up your customer site.',
};

export default function SignupPage() {
  return (
    <AuthShell
      wide
      title="Take orders from every table, without the app."
      subtitle="Customers scan the QR at their table, room or court, browse your menu and order in seconds. Your staff see every order on a live board. No download, no commission on the food you sell."
      footer={
        <>
          Already have an account?{' '}
          <a href="/login" style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}>
            Sign in
          </a>
        </>
      }
    >
      <ul
        style={{
          margin: '0 0 1.25rem',
          padding: 0,
          listStyle: 'none',
          display: 'grid',
          gap: '0.5rem',
          fontSize: '0.875rem',
          color: AUTH_BRAND.inkMuted,
        }}
      >
        <Bullet>A customer site at your own address, branded with your colours.</Bullet>
        <Bullet>One QR code per venue, printable and replaceable.</Bullet>
        <Bullet>Orders routed straight to the right station, with stock and modifiers.</Bullet>
      </ul>

      <h2 id="signup-heading" style={{ margin: '0 0 0.25rem', fontSize: '1.0625rem', fontWeight: 700 }}>
        Tell us about your business
      </h2>
      <p style={{ margin: '0 0 1.25rem', fontSize: '0.8125rem', color: AUTH_BRAND.inkMuted }}>
        We review every request by hand and set your business up for you. It usually takes less
        than a day.
      </p>

      <SignupForm />
    </AuthShell>
  );
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <li style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
      <svg
        width="16"
        height="16"
        viewBox="0 0 20 20"
        fill="none"
        stroke={AUTH_BRAND.emerald}
        strokeWidth="2"
        aria-hidden="true"
        style={{ flexShrink: 0, marginTop: '0.2rem' }}
      >
        <path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{children}</span>
    </li>
  );
}
