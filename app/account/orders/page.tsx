import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment } from '@/lib/order-status';
import { listCustomerOrders } from '@/lib/customer-accounts';
import { Card } from '@/components/ui';
import { AccountShell } from '../account-shell';
import { SectionTitle, StatusBadge } from '../account-parts';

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

  const orders = await listCustomerOrders(user.id);

  return (
    <AccountShell
      title="Your orders"
      subtitle="Orders you place while signed in are kept here."
      email={user.email ?? undefined}
    >
      <SectionTitle count={orders.length > 0 ? orders.length : undefined}>Order history</SectionTitle>

      {orders.length === 0 ? (
        <Card>
          <div className="vhu-empty">
            <div style={{ maxWidth: '26rem' }}>
              <strong>No orders yet</strong>
              <p>Orders you place while signed in appear here, and stay here across visits.</p>
            </div>
            <Link href="/" className="vhu-btn vhu-btn-primary">
              Find a menu
            </Link>
          </div>
        </Card>
      ) : (
        <Card style={{ overflow: 'hidden' }}>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {orders.map((order) => {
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
                      <span className="vhu-row-meta">
                        {new Date(order.createdAt).toLocaleString()}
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
        </Card>
      )}
    </AccountShell>
  );
}
