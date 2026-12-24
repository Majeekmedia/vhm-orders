import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment, presentPayment } from '@/lib/order-status';
import { loadCustomerOrder } from '@/lib/customer-accounts';
import { Badge, Card } from '@/components/ui';
import { AccountShell } from '../../account-shell';
import { ACCOUNT_PRIMARY_LINK } from '../../account-ui';
import {
  AmountRow,
  SectionTitle,
  StatCard,
  accountGhostLink,
} from '../../account-parts';
import { OrderProgress } from '../order-progress';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Order details - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

function toneFor(tone: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (tone === 'success') return 'success';
  if (tone === 'stop') return 'danger';
  if (tone === 'progress') return 'info';
  return 'neutral';
}

function paymentTone(paymentStatus: string): 'neutral' | 'success' | 'warning' {
  if (paymentStatus === 'paid') return 'success';
  if (paymentStatus === 'pending_payment' || paymentStatus === 'unpaid') return 'warning';
  return 'neutral';
}

export default async function AccountOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getSignedInUser();
  if (!user) redirect('/account/signin');

  // Ownership check lives in the loader: another customer's order (or a guest order)
  // resolves to null, and this 404s identically - never a "not yours" that confirms it.
  const order = await loadCustomerOrder(user.id, id);
  if (!order) notFound();

  const status = presentFulfilment(order.fulfilmentStatus);
  const payment = presentPayment(order.paymentStatus);

  const publicStatusUrl =
    order.statusToken !== null && order.businessSlug !== ''
      ? `/${order.businessSlug}/order/${order.statusToken}`
      : null;

  const orderMoreUrl =
    order.venueQrToken !== null && order.businessSlug !== ''
      ? `/${order.businessSlug}/t/${order.venueQrToken}${order.servicePointId !== null ? `?table=${order.servicePointId}` : ''}`
      : null;

  const moneyRows: { label: string; value: number; show: boolean }[] = [
    { label: 'Subtotal', value: order.subtotalKobo, show: true },
    { label: 'Discount', value: -order.discountKobo, show: order.discountKobo > 0 },
    { label: 'Service charge', value: order.serviceChargeKobo, show: order.serviceChargeKobo > 0 },
    { label: 'Tax', value: order.taxKobo, show: order.taxKobo > 0 },
    { label: 'Service fee', value: order.serviceFeeKobo, show: order.serviceFeeKobo > 0 },
  ];

  const stopped = order.fulfilmentStatus === 'rejected' || order.fulfilmentStatus === 'cancelled';

  const placeLine =
    order.venueName !== null
      ? `${order.businessName} \u00b7 ${order.venueName}${order.servicePointLabel !== null ? ` \u00b7 ${order.servicePointLabel}` : ''}`
      : order.businessName;

  return (
    <AccountShell
      eyebrow="Your account"
      title={order.reference}
      subtitle={placeLine}
      email={user.email ?? undefined}
    >
      <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
        <Link
          href="/account/orders"
          className="focus-ring"
          style={{ color: 'var(--color-accent)', textDecoration: 'none', fontWeight: 600 }}
        >
          {'\u2190'} All orders
        </Link>
      </p>

      {/*
        The same summary row the dashboard opens with: four label-and-value stat
        cards, same padding, same serif numerals. The status explanation sits under the
        Status card as its `hint` rather than as a separate paragraph.
      */}
      <section
        aria-label="Order summary"
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))',
        }}
      >
        <StatCard
          label="Status"
          value={<Badge tone={toneFor(status.tone)}>{status.label}</Badge>}
          hint={status.detail}
        />
        <StatCard
          label="Payment"
          value={
            <>
              <Badge tone={paymentTone(order.paymentStatus)}>{payment}</Badge>
              <span style={{ display: 'block', marginTop: 'var(--space-2)' }}>
                {formatNaira(order.totalKobo)}
              </span>
            </>
          }
        />
        <StatCard label="Placed" value={new Date(order.createdAt).toLocaleDateString()} hint={new Date(order.createdAt).toLocaleTimeString()} />
        <StatCard label="Items" value={String(order.items.reduce((sum, item) => sum + item.qty, 0))} />
      </section>

      <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <SectionTitle>Items</SectionTitle>
        <Card style={{ padding: 'var(--space-4)' }}>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-3)' }}>
            {order.items.map((item, index) => (
              <li
                key={`${item.name}-${index}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 'var(--space-4)',
                  flexWrap: 'wrap',
                  borderBottom:
                    index === order.items.length - 1 ? 'none' : '1px solid var(--color-border)',
                  paddingBottom: index === order.items.length - 1 ? 0 : 'var(--space-3)',
                }}
              >
                <div style={{ display: 'grid', gap: '0.125rem', minWidth: 0 }}>
                  <span style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--color-text)', fontSize: 'var(--text-md)' }}>
                    {item.qty}&times; {item.name}
                  </span>
                  {item.variantName !== null && (
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                      {item.variantName}
                    </span>
                  )}
                  {item.modifierNames.length > 0 && (
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                      {item.modifierNames.join(', ')}
                    </span>
                  )}
                  {item.notes !== null && item.notes.trim() !== '' && (
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-subtle)' }}>
                      Note: {item.notes}
                    </span>
                  )}
                </div>
                <span
                  className="tabular-nums"
                  style={{ fontWeight: 'var(--weight-semibold)', whiteSpace: 'nowrap' }}
                >
                  {formatNaira(item.unitPriceKobo * item.qty)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <div
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))',
          alignItems: 'start',
        }}
      >
        <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
          <SectionTitle>Order total</SectionTitle>
          <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
            <dl style={{ margin: 0, display: 'grid', gap: 'var(--space-2)' }}>
              {moneyRows
                .filter((row) => row.show)
                .map((row) => (
                  <AmountRow key={row.label} label={row.label}>
                    {formatNaira(row.value)}
                  </AmountRow>
                ))}
              <AmountRow label="Total" emphasis>
                {formatNaira(order.totalKobo)}
              </AmountRow>
            </dl>
            {order.notes.trim() !== '' && (
              <p style={{ margin: 'var(--space-3) 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                Notes: {order.notes}
              </p>
            )}
          </Card>
        </section>

        {!stopped && (
          <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <SectionTitle>Progress</SectionTitle>
            <Card style={{ padding: 'var(--space-4)' }}>
              <OrderProgress status={order.fulfilmentStatus} />
            </Card>
          </section>
        )}
      </div>

      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        {publicStatusUrl !== null && (
          <Link href={publicStatusUrl} style={ACCOUNT_PRIMARY_LINK}>
            {status.terminal ? 'View order receipt' : 'Track this order live'}
          </Link>
        )}
        {orderMoreUrl !== null && (
          <Link href={orderMoreUrl} className="focus-ring" style={accountGhostLink}>
            Order more from {order.businessName}
          </Link>
        )}
      </div>
    </AccountShell>
  );
}
