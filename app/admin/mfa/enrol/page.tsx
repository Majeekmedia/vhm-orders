/**
 * MFA enrolment page.
 *
 * Reachable only by a signed-in platform admin who has **no verified factor yet**.
 * Anyone else is sent onward: an enrolled admin belongs at the challenge, and a
 * non-admin belongs nowhere near this page.
 */

import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState } from '@/lib/mfa';
import { EnrolForm } from './enrol-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Set up two-factor authentication',
  robots: { index: false, follow: false },
};

export default async function MfaEnrolPage() {
  const user = await getSignedInUser();
  if (!user) notFound();

  const actor = await getPlatformActor();
  if (!actor) notFound();

  const assurance = await getAssuranceState();
  // Already enrolled and verified: nothing to do here.
  if (!assurance.needsEnrolment) redirect('/admin');

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc', padding: '1.5rem', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: '26rem', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '2rem' }}>
        <h1 style={{ margin: '0 0 0.25rem', fontSize: '1.25rem' }}>Two-factor authentication</h1>
        <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#475569' }}>
          Required for platform administrators.
        </p>
        <EnrolForm />
      </div>
    </main>
  );
}
