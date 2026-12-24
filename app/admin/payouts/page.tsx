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
import { AdminShell } from '../admin-shell';
import { adminCard } from '../admin-ui';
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
      {payouts.length === 0 ? (
        <div style={{ ...adminCard, background: '#fffdf9', borderStyle: 'dashed' }}>
          <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>No payouts yet</p>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: '#5c503d' }}>
            When a business requests a payout from its wallet, it appears here for approval.
          </p>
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
