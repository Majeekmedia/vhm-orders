import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { verificationStatus, UNVERIFIED_NOTICE } from '@/lib/customer-auth';
import { formatNaira } from '@/lib/money';
import { listCustomerOrders, listCustomerRecords } from '@/lib/customer-accounts';
import { Badge, Banner, Card, Panel } from '@/components/ui';
import { AccountShell } from '../account-shell';
import { SendVerifyButton } from '../send-verify-button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your details - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function AccountDetailsPage() {
  const user = await getSignedInUser();
  if (!user) redirect('/account/signin');

  const verified = verificationStatus(user.emailVerified) === 'verified';
  const [records, orders] = await Promise.all([
    listCustomerRecords(user.id),
    listCustomerOrders(user.id),
  ]);

  const spentByBusiness = new Map<string, number>();
  for (const order of orders) {
    spentByBusiness.set(order.businessId ?? order.businessName, (spentByBusiness.get(order.businessId ?? order.businessName) ?? 0) + order.totalKobo);
  }

  const displayName = records[0]?.name ?? user.name;

  return (
    <AccountShell
      title="Your details"
      subtitle="What we keep for you, and the businesses you have ordered from."
      email={user.email ?? undefined}
    >
      {!verified && (
        <Banner tone="warning" title="Email not verified">
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <p style={{ margin: 0 }}>{UNVERIFIED_NOTICE}</p>
            <SendVerifyButton email={user.email ?? ''} />
          </div>
        </Banner>
      )}

      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-serif)',
          fontSize: 'var(--text-lg)',
          fontWeight: 'var(--weight-bold)',
        }}
      >
        Your details
      </h2>

      <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
        <dl
          style={{
            margin: 0,
            display: 'grid',
            gap: 'var(--space-3)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
          }}
        >
          <Detail label="Name" value={displayName ?? '\u2014'} />
          <Detail
            label="Phone"
            value={records.find((r) => r.phone !== null)?.phone ?? user.phone ?? '\u2014'}
          />
          <Detail label="Email" value={user.email ?? '\u2014'} />
          <Detail
            label="Email status"
            value={
              <Badge tone={verified ? 'success' : 'warning'}>
                {verified ? 'Verified' : 'Not verified'}
              </Badge>
            }
          />
        </dl>
        <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-subtle)' }}>
          Each business keeps its own copy of your name and phone. Changing them at one business
          does not change the others.
        </p>
      </Card>

      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-serif)',
          fontSize: 'var(--text-lg)',
          fontWeight: 'var(--weight-bold)',
        }}
      >
        Businesses you have ordered from{records.length > 0 ? ` (${records.length})` : ''}
      </h2>

      {records.length === 0 ? (
        <Card style={{ padding: 'var(--space-4)' }}>
          <p style={{ margin: 0, fontSize: 'var(--text-base)', color: 'var(--color-text-muted)' }}>
            None yet. When you order at a business while signed in, it appears here.
          </p>
        </Card>
      ) : (
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-3)',
            gridTemplateColumns: 'repeat(auto-fill, minmax(18rem, 1fr))',
          }}
        >
          {records.map((record) => {
            const spent = spentByBusiness.get(record.businessId) ?? 0;
            return (
              <Panel key={record.id} title={record.businessName} meta={`Since ${new Date().toLocaleDateString()}`}>
                <div style={{ display: 'grid', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>Name kept</span>
                    <span style={{ fontWeight: 'var(--weight-semibold)' }}>{record.name || '\u2014'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>Phone kept</span>
                    <span style={{ fontWeight: 'var(--weight-semibold)' }}>{record.phone ?? '\u2014'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>Ordered</span>
                    <span className="tabular-nums" style={{ fontWeight: 'var(--weight-semibold)' }}>
                      {formatNaira(spent)}
                    </span>
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </AccountShell>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: '0.125rem' }}>
      <dt
        style={{
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          color: 'var(--color-text-subtle)',
        }}
      >
        {label}
      </dt>
      <dd style={{ margin: 0, fontSize: 'var(--text-md)', fontWeight: 'var(--weight-semibold)' }}>
        {value}
      </dd>
    </div>
  );
}
