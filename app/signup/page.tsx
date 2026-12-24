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
import Link from 'next/link';
import { SignupForm } from './signup-form';

export const metadata: Metadata = {
  title: 'Get your business online - Village Headmaster Orders',
  description:
    'QR ordering for restaurants, bars, hotels and courts. Tell us about your business and we will set up your customer site.',
};

export default function SignupPage() {
  return (
    <main
      style={{
        minHeight: '100svh',
        background: '#f8f3eb',
        color: '#1e160c',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: '44rem',
          margin: '0 auto',
          padding: '2rem 1.25rem 3rem',
          display: 'grid',
          gap: '2rem',
        }}
      >
        <header style={{ display: 'grid', gap: '0.75rem' }}>
          <Link
            href="/"
            style={{ fontSize: '0.8125rem', color: '#8a7a62', textDecoration: 'none' }}
          >
            Village Headmaster Orders
          </Link>
          <h1 style={{ margin: 0, fontSize: '1.875rem', lineHeight: 1.15, letterSpacing: '-0.01em' }}>
            Take orders from every table, without the app.
          </h1>
          <p style={{ margin: 0, fontSize: '1rem', lineHeight: 1.6, color: '#5c503d', maxWidth: '34rem' }}>
            Customers scan the QR at their table, browse your menu and order in seconds.
            Your staff see every order on a live board. No download, no commission on the
            food you sell.
          </p>

          <ul
            style={{
              margin: '0.5rem 0 0',
              padding: 0,
              listStyle: 'none',
              display: 'grid',
              gap: '0.5rem',
              fontSize: '0.9375rem',
              color: '#3f3626',
            }}
          >
            <Bullet>A customer site at your own address, branded with your colours.</Bullet>
            <Bullet>QR codes per table, room or court; staff activate each one.</Bullet>
            <Bullet>Orders routed straight to the right station, with stock and modifiers.</Bullet>
          </ul>
        </header>

        <section
          aria-labelledby="signup-heading"
          style={{
            background: '#ffffff',
            border: '1px solid #e9e0d2',
            borderRadius: 14,
            padding: '1.5rem',
          }}
        >
          <h2 id="signup-heading" style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>
            Tell us about your business
          </h2>
          <p style={{ margin: '0 0 1.25rem', fontSize: '0.875rem', color: '#5c503d' }}>
            We review every request by hand and set your business up for you. It usually
            takes less than a day.
          </p>

          <SignupForm />
        </section>
      </div>
    </main>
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
        stroke="#2f7d4f"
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
