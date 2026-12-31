import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment } from '@/lib/order-status';
import { verificationStatus, UNVERIFIED_NOTICE, firstNonEmpty } from '@/lib/customer-auth';
import { listCustomerOrders, listCustomerRecords } from '@/lib/customer-accounts';
import { Banner, Card, Panel } from '@/components/ui';
import { AccountShell } from './account-shell';
import { DetailItem, SectionTitle, StatCard, StatusBadge } from './account-parts';
import { SendVerifyButton } from './send-verify-button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your account - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

function toneFor(tone: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (tone === 'success') return 'success';
  if (tone === 'stop') return 'danger';
  if (tone === 'progress') return 'info';
  return 'neutral';
}

export default async function AccountPage() {
  const user = await getSignedInUser();
  if (!user) redirect('/account/signin');

  const verified = verificationStatus(user.emailVerified) === 'verified';
  const [records, orders] = await Promise.all([
    listCustomerRecords(user.id),
    listCustomerOrders(user.id),
  ]);

  const spent = orders.reduce((sum, order) => sum + order.totalKobo, 0);
  const recent = orders.slice(0, 5);
  const displayName = user.name ?? records[0]?.name ?? user.email ?? 'there';

  return (
    <AccountShell
      title={`Welcome back, ${displayName.split(' ')[0]}`}
      subtitle="Your orders, your details and the businesses you order from."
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

      <section aria-label="Account summary" className="vhu-stats">
        <StatCard label="Orders placed" value={String(orders.length)} />
        <StatCard label="Total spent" value={formatNaira(spent)} />
        <StatCard label="Businesses" value={String(records.length)} />
        <StatCard label="Email" value={verified ? 'Verified' : 'Not verified'} />
      </section>

      <section style={{ display: 'grid', gap: '0.75rem' }}>
        <SectionTitle>Recent orders</SectionTitle>
        <Card style={{ overflow: 'hidden' }}>
          {recent.length === 0 ? (
            <div className="vhu-empty">
              <div style={{ maxWidth: '26rem' }}>
                <strong>No orders yet</strong>
                <p>Scan a table QR or open a menu while signed in and your orders will show here.</p>
              </div>
              <Link href="/" className="vhu-btn vhu-btn-primary">
                Find a menu
              </Link>
            </div>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {recent.map((order) => {
                const status = presentFulfilment(order.fulfilmentStatus);
                const detailUrl = `/account/orders/${order.id}`;
                return (
                  <li key={order.id} className="vhu-row">
                    <Link href={detailUrl} className="vhu-row-link">
                      <span className="vhu-row-main">
                        <span className="vhu-row-ref">{order.reference}</span>
                        <span className="vhu-row-meta">
                          {order.businessName}
                          {order.venueName ? ` · ${order.venueName}` : ''}
                        </span>
                      </span>
                      <span className="vhu-row-side">
                        <StatusBadge tone={toneFor(status.tone)}>{status.label}</StatusBadge>
                        <span className="vhu-row-total">{formatNaira(order.totalKobo)}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {orders.length > recent.length && (
          <p style={{ margin: 0, fontSize: '0.875rem' }}>
            <Link href="/account/orders" style={{ color: 'var(--vhu-accent)', fontWeight: 600 }}>
              See all {orders.length} orders
            </Link>
          </p>
        )}
      </section>

      <section style={{ display: 'grid', gap: '0.75rem' }}>
        <SectionTitle>Your details</SectionTitle>
        <Panel
          title="Saved profile"
          meta="Kept separately at each business you order from"
          actions={
            <Link
              href="/account/details"
              style={{ color: 'var(--vhu-accent)', fontWeight: 600, fontSize: '0.8125rem', textDecoration: 'none' }}
            >
              View details
            </Link>
          }
        >
          <dl className="vhu-details">
            <DetailItem label="Name">{user.name ?? records[0]?.name ?? '—'}</DetailItem>
            <DetailItem label="Phone">
              {firstNonEmpty(
                ...records.map((r) => r.phone),
                user.phone,
              ) ?? '—'}
            </DetailItem>
            <DetailItem label="Email">{user.email ?? '—'}</DetailItem>
          </dl>
        </Panel>
      </section>
    </AccountShell>
  );
}
