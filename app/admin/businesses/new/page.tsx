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
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { ProvisionForm } from './provision-form';
import { AdminShell, ADMIN_HEADER_LINK } from '../../admin-shell';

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
  if (mfaApplies(assurance) && !isAssuranceSatisfied(assurance)) redirect('/admin/mfa/challenge');

  return (
    <AdminShell
      title="New business"
      eyebrow="Provision a customer site"
      subtitle="Creates the business, five preset roles with their permissions, and the owner account - in that order. If any step fails, nothing is kept."
      width="52rem"
      current="/admin/businesses/new"
      actions={
        <Link href="/admin" className={ADMIN_HEADER_LINK}>
          Back to console
        </Link>
      }
    >
      <div className="vha-card">
        <ProvisionForm />
      </div>
    </AdminShell>
  );
}
