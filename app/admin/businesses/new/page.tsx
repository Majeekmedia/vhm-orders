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
import { AdminShell } from '../../admin-shell';
import { adminCard } from '../../admin-ui';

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
      actions={
        <Link
          href="/admin"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '0.4375rem 0.8125rem',
            borderRadius: 999,
            border: '1px solid rgba(255,255,255,0.28)',
            color: '#ffffff',
            textDecoration: 'none',
            fontSize: '0.8125rem',
            fontWeight: 600,
          }}
        >
          Back to console
        </Link>
      }
    >
      <div style={adminCard}>
        <ProvisionForm />
      </div>
    </AdminShell>
  );
}
