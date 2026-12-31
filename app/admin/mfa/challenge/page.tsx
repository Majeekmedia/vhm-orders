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
    <div className="vhm-admin">
      <main className="vha-standalone">
        <div className="vha-standalone-card">
          <h1>Two-factor verification</h1>
          <p>Signed in as {user.email ?? 'unknown'}</p>
          <ChallengeForm />
        </div>
      </main>
    </div>
  );
}
