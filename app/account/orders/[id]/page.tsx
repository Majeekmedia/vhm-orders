import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment, presentPayment } from '@/lib/order-status';
import { loadCustomerOrder } from '@/lib/customer-accounts';
import { Badge, Card, Panel } from '@/components/ui';
import { AccountShell } from '../../account-shell';
import { ACCOUNT_PRIMARY_LINK } from '../../account-ui';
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

  return (
    <AccountShell
      eyebrow="Your account"
      title={order.reference}
      subtitle={
        order.venueName !== null
          ? `${order.businessName} \u00b7 ${order.venueName}${order.servicePointLabel !== null ? ` \u00b7 ${order.servicePointLabel}` : ''}`
          : order.businessName
      }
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

      <section
        aria-label="Order summary"
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
        }}
      >
        <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-2)' }}>
          <p
            style={{
              margin: 0,
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--color-text-subtle)',
            }}
          >
            Status
          </p>
          <div>
            <Badge tone={toneFor(status.tone)}>{status.label}</Badge>
          </div>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
            {status.detail}
          </p>
        </Card>

        <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-2)' }}>
          <p
            style={{
              margin: 0,
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--color-text-subtle)',
            }}
          >
            Payment
          </p>
          <div>
            <Badge tone={paymentTone(order.paymentStatus)}>{payment}</Badge>
          </div>
          <p
            className="tabular-nums"
            style={{
              margin: 0,
              fontFamily: 'var(--font-serif)',
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-bold)',
              lineHeight: 1.1,
            }}
          >
            {formatNaira(order.totalKobo)}
          </p>
        </Card>

        <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-2)' }}>
          <p
            style={{
              margin: 0,
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--color-text-subtle)',
            }}
          >
            Placed
          </p>
          <p style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 'var(--weight-semibold)' }}>
            {new Date(order.createdAt).toLocaleString()}
          </p>
        </Card>
      </section>

      <Panel title="Items">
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
                <span style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--color-text)' }}>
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
      </Panel>

      <div
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))',
          alignItems: 'start',
        }}
      >
        <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
          <h2
            style={{
              margin: 0,
              fontFamily: 'var(--font-serif)',
              fontSize: 'var(--text-md)',
              fontWeight: 'var(--weight-bold)',
            }}
          >
            Order total
          </h2>
          <dl style={{ margin: 0, display: 'grid', gap: 'var(--space-2)' }}>
            {moneyRows
              .filter((row) => row.show)
              .map((row) => (
                <div
                  key={row.label}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 'var(--space-3)',
                    fontSize: 'var(--text-sm)',
                  }}
                >
                  <dt style={{ color: 'var(--color-text-muted)' }}>{row.label}</dt>
                  <dd className="tabular-nums" style={{ margin: 0 }}>
                    {formatNaira(row.value)}
                  </dd>
                </div>
              ))}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 'var(--space-3)',
                borderTop: '1px solid var(--color-border)',
                paddingTop: 'var(--space-2)',
                fontWeight: 'var(--weight-bold)',
              }}
            >
              <dt>Total</dt>
              <dd className="tabular-nums" style={{ margin: 0 }}>
                {formatNaira(order.totalKobo)}
              </dd>
            </div>
          </dl>
          {order.notes.trim() !== '' && (
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
              Notes: {order.notes}
            </p>
          )}
        </Card>

        {order.fulfilmentStatus !== 'rejected' && order.fulfilmentStatus !== 'cancelled' && (
          <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-serif)',
                fontSize: 'var(--text-md)',
                fontWeight: 'var(--weight-bold)',
              }}
            >
              Progress
            </h2>
            <OrderProgress status={order.fulfilmentStatus} />
          </Card>
        )}
      </div>

      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        {publicStatusUrl !== null && (
          <Link href={publicStatusUrl} style={ACCOUNT_PRIMARY_LINK}>
            {status.terminal ? 'View order receipt' : 'Track this order live'}
          </Link>
        )}
        {orderMoreUrl !== null && (
          <Link
            href={orderMoreUrl}
            className="focus-ring"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '0.5625rem 1rem',
              borderRadius: 8,
              border: '1px solid var(--color-border-strong)',
              background: 'var(--color-surface)',
              color: 'var(--color-text)',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            Order more from {order.businessName}
          </Link>
        )}
      </div>
    </AccountShell>
  );
}
