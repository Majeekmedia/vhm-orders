/**
 * MFA enrolment page.
 *
 * Reachable only by a signed-in platform admin who has **no verified factor yet**.
 * Anyone else is sent onward: an enrolled admin belongs at the challenge, and a
 * non-admin belongs nowhere near this page.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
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
  // Already enrolled: nothing to do here.
  if (!assurance.needsEnrolment) redirect('/admin');

  return (
    <div className="vhm-admin">
      <main className="vha-standalone">
        <div className="vha-standalone-card">
          <h1>Two-factor authentication</h1>
          <p>
            Optional for platform administrators. Turn it on to protect this console with an
            authenticator app; once on, it is required every time you sign in.
          </p>
          <EnrolForm />
          <p className="vha-back">
            <Link href="/admin">Not now - back to the console</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
