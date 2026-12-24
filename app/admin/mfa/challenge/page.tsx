/**
 * MFA challenge page.
 *
 * Reachable by a platform admin with a verified factor who has not yet completed it
 * this session. An admin with no factor is sent to enrolment instead; anyone else
 * gets a 404, consistent with the console.
 */

import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, mfaApplies, satisfiesAal2 } from '@/lib/mfa';
import { ChallengeForm } from './challenge-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Two-factor verification',
  robots: { index: false, follow: false },
};

export default async function MfaChallengePage() {
  const user = await getSignedInUser();
  if (!user) notFound();

  const actor = await getPlatformActor();
  if (!actor) notFound();

  const assurance = await getAssuranceState();
  // No factor enrolled: MFA is opt-in, so nothing to challenge - the console is open.
  if (!mfaApplies(assurance)) redirect('/admin');
  if (satisfiesAal2(assurance)) redirect('/admin');

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: '#f8fafc',
        padding: '1.5rem',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '26rem',
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '2rem',
        }}
      >
        <h1 style={{ margin: '0 0 0.25rem', fontSize: '1.25rem' }}>Two-factor verification</h1>
        <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#475569' }}>
          Signed in as {user.email ?? 'unknown'}
        </p>
        <ChallengeForm />
      </div>
    </main>
  );
}
