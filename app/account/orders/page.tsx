import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment } from '@/lib/order-status';
import { listCustomerOrders, listCustomerRecords } from '@/lib/customer-accounts';
import { Badge, Card, EmptyState, SectionHeader } from '@/components/ui';
import { AccountShell } from '../account-shell';
import { ACCOUNT_PRIMARY_LINK } from '../account-ui';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your orders - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

function toneFor(tone: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (tone === 'success') return 'success';
  if (tone === 'stop') return 'danger';
  if (tone === 'progress') return 'info';
  return 'neutral';
}

export default async function AccountOrdersPage() {
  const user = await getSignedInUser();
  if (!user) redirect('/account/signin');

  const [orders, records] = await Promise.all([
    listCustomerOrders(user.id),
    listCustomerRecords(user.id),
  ]);

  return (
    <AccountShell
      title="Your orders"
      subtitle="Orders you place while signed in are kept here."
      email={user.email ?? undefined}
    >
      <SectionHeader
        title="Order history"
        {...(orders.length > 0 ? { count: orders.length } : {})}
        {...(records.length > 0
          ? {
              description: `Orders across ${records.length} business${records.length === 1 ? '' : 'es'} you have ordered from.`,
            }
          : {})}
      />

      {orders.length === 0 ? (
        <Card style={{ padding: 'var(--space-4)' }}>
          <EmptyState
            action={
              <Link href="/" style={ACCOUNT_PRIMARY_LINK}>
                Find a menu
              </Link>
            }
          >
            <p style={{ margin: 0, fontWeight: 'var(--weight-semibold)', color: 'var(--color-text)' }}>
              No orders yet
            </p>
            <p style={{ margin: 'var(--space-1) 0 0' }}>
              Orders you place while signed in appear here, and stay here across visits.
            </p>
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {orders.map((order, index) => {
              const status = presentFulfilment(order.fulfilmentStatus);
              const statusUrl =
                order.statusToken !== null && order.businessSlug !== ''
                  ? `/${order.businessSlug}/order/${order.statusToken}`
                  : null;
              const row = (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 'var(--space-4)',
                    flexWrap: 'wrap',
                    padding: 'var(--space-4)',
                  }}
                >
                  <div style={{ display: 'grid', gap: '0.125rem', minWidth: 0 }}>
                    <span
                      style={{
                        fontWeight: 'var(--weight-semibold)',
                        fontSize: 'var(--text-md)',
                        color: 'var(--color-text)',
                      }}
                    >
                      {order.reference}
                    </span>
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                      {order.businessName}
                      {order.venueName ? ` \u00b7 ${order.venueName}` : ''}
                    </span>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-subtle)' }}>
                      {new Date(order.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                    <Badge tone={toneFor(status.tone)}>{status.label}</Badge>
                    <span
                      className="tabular-nums"
                      style={{ fontWeight: 'var(--weight-semibold)', fontSize: 'var(--text-md)' }}
                    >
                      {formatNaira(order.totalKobo)}
                    </span>
                  </div>
                </div>
              );
              return (
                <li
                  key={order.id}
                  style={{
                    borderBottom:
                      index === orders.length - 1 ? 'none' : '1px solid var(--color-border)',
                  }}
                >
                  {statusUrl !== null ? (
                    <Link
                      href={statusUrl}
                      className="focus-ring vh-lift"
                      style={{ display: 'block', textDecoration: 'none', color: 'inherit', borderRadius: 'var(--radius-md)' }}
                    >
                      {row}
                    </Link>
                  ) : (
                    row
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </AccountShell>
  );
}
