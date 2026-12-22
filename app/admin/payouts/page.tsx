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
import { getAssuranceState, satisfiesAal2 } from '@/lib/mfa';
import { getServiceClient } from '@/lib/supabase';
import { formatNaira } from '@/lib/money';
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
  if (assurance.needsEnrolment) redirect('/admin/mfa/enrol');
  if (!satisfiesAal2(assurance)) redirect('/admin/mfa/challenge');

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
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '60rem',
        margin: '0 auto',
        color: '#0f172a',
      }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <Link href="/admin" style={{ color: '#1d4ed8' }}>
          ← Back to platform console
        </Link>
      </nav>

      <header style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Payouts</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
          Approve a requested payout to send it by Paystack transfer. Approval is recorded
          against the ledger and cannot be undone — a failure is reversed as a compensating entry.
        </p>
      </header>

      {payouts.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: '#64748b' }}>No payouts yet.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
          {payouts.map((payout) => (
            <PayoutRow key={payout.id} payout={payout} />
          ))}
        </ul>
      )}
    </main>
  );
}
