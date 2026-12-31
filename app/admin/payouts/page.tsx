/**
 * Payouts — platform console (FR-035).
 *
 * Guarded exactly like the rest of `/admin`: session → platform admin → MFA (aal2).
 * Payouts are the highest-value action in the platform, which is why the RLS policy
 * on `payouts` itself is restrictive on aal2.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { getServiceClient } from '@/lib/supabase';
import { formatNaira } from '@/lib/money';
import { AdminShell, ADMIN_HEADER_LINK } from '../admin-shell';
import { PayoutRow, type PayoutRowView } from './payout-row';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Payouts — Platform Console',
  robots: { index: false, follow: false },
};

interface Row {
  id: string;
  business_id: string;
  amount_kobo: number;
  status: string;
  requested_at: string;
  failure_reason: string;
  businesses: { name: string } | null;
}

export default async function PayoutsPage() {
  const user = await getSignedInUser();
  if (!user) notFound();
  const actor = await getPlatformActor();
  if (!actor) notFound();

  const assurance = await getAssuranceState();
  if (mfaApplies(assurance) && !isAssuranceSatisfied(assurance)) redirect('/admin/mfa/challenge');

  const supabase = getServiceClient();
  const { data } = await supabase
    .from('payouts')
    .select('id, business_id, amount_kobo, status, requested_at, failure_reason, businesses ( name )')
    .order('requested_at', { ascending: false })
    .limit(100)
    .returns<Row[]>();

  const payouts: PayoutRowView[] = (data ?? []).map((row) => ({
    id: row.id,
    businessName: row.businesses?.name ?? '(unknown business)',
    amountFormatted: formatNaira(row.amount_kobo),
    status: row.status,
    requestedAt: row.requested_at.slice(0, 16).replace('T', ' '),
    failureReason: row.failure_reason,
  }));

  return (
    <AdminShell
      title="Payouts"
      eyebrow="Money out"
      subtitle="Approve a requested payout to send it by Paystack transfer. Approval is recorded against the ledger and cannot be undone - a failure is reversed as a compensating entry."
      current="/admin/payouts"
      actions={
        <Link href="/admin" className={ADMIN_HEADER_LINK}>
          Back to console
        </Link>
      }
    >
      {payouts.length === 0 ? (
        <div className="vha-empty">
          <strong>No payouts yet</strong>
          <p>When a business requests a payout from its wallet, it appears here for approval.</p>
        </div>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.75rem' }}>
          {payouts.map((payout) => (
            <PayoutRow key={payout.id} payout={payout} />
          ))}
        </ul>
      )}
    </AdminShell>
  );
}
