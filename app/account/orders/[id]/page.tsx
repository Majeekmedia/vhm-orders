import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment, presentPayment } from '@/lib/order-status';
import { loadCustomerOrder } from '@/lib/customer-accounts';
import { Card } from '@/components/ui';
import { AccountShell } from '../../account-shell';
import {
  AmountRow,
  SectionTitle,
  StatCard,
  StatusBadge,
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
      <p style={{ margin: 0, fontSize: '0.8125rem' }}>
        <Link
          href="/account/orders"
          style={{ color: 'var(--vhu-accent)', textDecoration: 'none', fontWeight: 600 }}
        >
          {'\u2190'} All orders
        </Link>
      </p>

      {/*
        The same summary row the dashboard opens with: four label-and-value stat
        cards, same padding, same tabular numerals. The status explanation sits under the
        Status card as its `hint` rather than as a separate paragraph.
      */}
      <section aria-label="Order summary" className="vhu-stats">
        <StatCard
          label="Status"
          value={<StatusBadge tone={toneFor(status.tone)}>{status.label}</StatusBadge>}
          hint={status.detail}
        />
        <StatCard
          label="Payment"
          value={
            <>
              <StatusBadge tone={paymentTone(order.paymentStatus)}>{payment}</StatusBadge>
              <span style={{ display: 'block', marginTop: '0.5rem' }}>
                {formatNaira(order.totalKobo)}
              </span>
            </>
          }
        />
        <StatCard label="Placed" value={new Date(order.createdAt).toLocaleDateString()} hint={new Date(order.createdAt).toLocaleTimeString()} />
        <StatCard label="Items" value={String(order.items.reduce((sum, item) => sum + item.qty, 0))} />
      </section>

      <section style={{ display: 'grid', gap: '0.75rem' }}>
        <SectionTitle>Items</SectionTitle>
        <Card style={{ padding: '1rem' }}>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.75rem' }}>
            {order.items.map((item, index) => (
              <li
                key={`${item.name}-${index}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  flexWrap: 'wrap',
                  borderBottom:
                    index === order.items.length - 1 ? 'none' : '1px solid var(--vhu-border)',
                  paddingBottom: index === order.items.length - 1 ? 0 : '0.75rem',
                }}
              >
                <div style={{ display: 'grid', gap: '0.125rem', minWidth: 0 }}>
                  <span style={{ fontWeight: 700, color: 'var(--vhu-text)', fontSize: '0.9375rem' }}>
                    {item.qty}&times; {item.name}
                  </span>
                  {item.variantName !== null && (
                    <span style={{ fontSize: '0.8125rem', color: 'var(--vhu-text-muted)' }}>
                      {item.variantName}
                    </span>
                  )}
                  {item.modifierNames.length > 0 && (
                    <span style={{ fontSize: '0.8125rem', color: 'var(--vhu-text-muted)' }}>
                      {item.modifierNames.join(', ')}
                    </span>
                  )}
                  {item.notes !== null && item.notes.trim() !== '' && (
                    <span style={{ fontSize: '0.8125rem', color: 'var(--vhu-text-subtle)' }}>
                      Note: {item.notes}
                    </span>
                  )}
                </div>
                <span className="tabular-nums" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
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
          gap: '1rem',
          gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))',
          alignItems: 'start',
        }}
      >
        <section style={{ display: 'grid', gap: '0.75rem' }}>
          <SectionTitle>Order total</SectionTitle>
          <Card style={{ padding: '1rem', display: 'grid', gap: '0.75rem' }}>
            <dl style={{ margin: 0, display: 'grid', gap: '0.5rem' }}>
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
              <p style={{ margin: '0.75rem 0 0', fontSize: '0.8125rem', color: 'var(--vhu-text-muted)' }}>
                Notes: {order.notes}
              </p>
            )}
          </Card>
        </section>

        {!stopped && (
          <section style={{ display: 'grid', gap: '0.75rem' }}>
            <SectionTitle>Progress</SectionTitle>
            <Card style={{ padding: '1rem' }}>
              <OrderProgress status={order.fulfilmentStatus} />
            </Card>
          </section>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        {publicStatusUrl !== null && (
          <Link href={publicStatusUrl} className="vhu-btn vhu-btn-primary">
            {status.terminal ? 'View order receipt' : 'Track this order live'}
          </Link>
        )}
        {orderMoreUrl !== null && (
          <Link href={orderMoreUrl} className="vhu-btn vhu-btn-secondary">
            Order more from {order.businessName}
          </Link>
        )}
      </div>
    </AccountShell>
  );
}
