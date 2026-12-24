import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment } from '@/lib/order-status';
import { verificationStatus, UNVERIFIED_NOTICE } from '@/lib/customer-auth';
import { listCustomerOrders, listCustomerRecords } from '@/lib/customer-accounts';
import { Banner, Badge, Card, Panel } from '@/components/ui';
import { AccountShell } from './account-shell';
import { ACCOUNT_PRIMARY_LINK } from './account-ui';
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

      <section
        aria-label="Account summary"
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))',
        }}
      >
        <StatCard label="Orders placed" value={String(orders.length)} />
        <StatCard label="Total spent" value={formatNaira(spent)} />
        <StatCard label="Businesses" value={String(records.length)} />
        <StatCard label="Email" value={verified ? 'Verified' : 'Not verified'} />
      </section>

      <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <SectionTitle>Recent orders</SectionTitle>
        <Card>
          {recent.length === 0 ? (
            <div
              style={{
                padding: 'var(--space-8) var(--space-4)',
                display: 'grid',
                gap: 'var(--space-3)',
                justifyItems: 'center',
                textAlign: 'center',
                color: 'var(--color-text-muted)',
              }}
            >
              <div style={{ maxWidth: '26rem' }}>
                <p style={{ margin: 0, fontWeight: 'var(--weight-semibold)', color: 'var(--color-text)' }}>
                  No orders yet
                </p>
                <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-base)' }}>
                  Scan a table QR or open a menu while signed in and your orders will show here.
                </p>
              </div>
              <Link href="/" style={ACCOUNT_PRIMARY_LINK}>
                Find a menu
              </Link>
            </div>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {recent.map((order, index) => {
                const status = presentFulfilment(order.fulfilmentStatus);
                const detailUrl = `/account/orders/${order.id}`;
                const inner = (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 'var(--space-4)',
                      flexWrap: 'wrap',
                      padding: 'var(--space-3) var(--space-4)',
                    }}
                  >
                    <div style={{ display: 'grid', gap: '0.125rem', minWidth: 0 }}>
                      <span style={{ fontWeight: 'var(--weight-semibold)' }}>{order.reference}</span>
                      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                        {order.businessName}
                        {order.venueName ? ` \u00b7 ${order.venueName}` : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                      <Badge tone={toneFor(status.tone)}>{status.label}</Badge>
                      <span className="tabular-nums" style={{ fontWeight: 'var(--weight-semibold)' }}>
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
                        index === recent.length - 1 ? 'none' : '1px solid var(--color-border)',
                    }}
                  >
                    <Link
                      href={detailUrl}
                      className="focus-ring"
                      style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}
                    >
                      {inner}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {orders.length > recent.length && (
          <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
            <Link href="/account/orders" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
              See all {orders.length} orders
            </Link>
          </p>
        )}
      </section>

      <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <SectionTitle>Your details</SectionTitle>
        <Panel
          title="Saved profile"
          meta="Kept separately at each business you order from"
          actions={
            <Link
              href="/account/details"
              style={{
                color: 'var(--color-accent)',
                fontWeight: 600,
                fontSize: 'var(--text-sm)',
                textDecoration: 'none',
              }}
            >
              View details
            </Link>
          }
        >
          <dl
            style={{
              margin: 0,
              display: 'grid',
              gap: 'var(--space-3)',
              gridTemplateColumns: 'repeat(auto-fit, minmax(10rem, 1fr))',
            }}
          >
            <Detail label="Name" value={user.name ?? records[0]?.name ?? '\u2014'} />
            <Detail
              label="Phone"
              value={records.find((r) => r.phone !== null)?.phone ?? user.phone ?? '\u2014'}
            />
            <Detail label="Email" value={user.email ?? '\u2014'} />
          </dl>
        </Panel>
      </section>
    </AccountShell>
  );
}

/**
 * A section heading for the account pages. The page-level H1 lives in the shell's navy
 * band, so section titles are H2s - two H1s on one page is a heading-order error.
 */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2
      style={{
        margin: 0,
        fontFamily: 'var(--font-serif)',
        fontSize: 'var(--text-lg)',
        fontWeight: 'var(--weight-bold)',
        color: 'var(--color-text)',
      }}
    >
      {children}
    </h2>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card style={{ padding: 'var(--space-4)', display: 'grid', gap: '0.25rem' }}>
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
        {label}
      </p>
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
        {value}
      </p>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'grid', gap: '0.125rem', minWidth: 0 }}>
      <dt
        style={{
          margin: 0,
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          color: 'var(--color-text-subtle)',
        }}
      >
        {label}
      </dt>
      <dd
        style={{
          margin: 0,
          fontSize: 'var(--text-md)',
          fontWeight: 'var(--weight-semibold)',
          overflowWrap: 'anywhere',
        }}
      >
        {value}
      </dd>
    </div>
  );
}
