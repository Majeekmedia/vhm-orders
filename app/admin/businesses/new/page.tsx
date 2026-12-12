/**
 * New business page (FR-001, AC-007).
 *
 * Same guard as the platform console: session, then platform grant, then aal2. A
 * signed-out or non-admin visitor gets a 404, not a redirect, so the existence of
 * this page is not advertised.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, satisfiesAal2 } from '@/lib/mfa';
import { ProvisionForm } from './provision-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'New business — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function NewBusinessPage() {
  const user = await getSignedInUser();
  if (!user) notFound();

  const actor = await getPlatformActor();
  if (!actor) notFound();

  const assurance = await getAssuranceState();
  if (assurance.needsEnrolment) redirect('/admin/mfa/enrol');
  if (!satisfiesAal2(assurance)) redirect('/admin/mfa/challenge');

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '48rem',
        margin: '0 auto',
        color: '#0f172a',
      }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem' }}>
        <Link href="/admin" style={{ color: '#1d4ed8' }}>
          ← Back to platform console
        </Link>
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>New business</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
          Creates the business, five preset roles with their permissions, and the owner
          account — in that order. If any step fails, nothing is kept.
        </p>
      </header>

      <ProvisionForm />
    </main>
  );
}
