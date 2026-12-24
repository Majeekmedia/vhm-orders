import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { formatNaira } from '@/lib/money';
import { presentFulfilment } from '@/lib/order-status';
import { verificationStatus, UNVERIFIED_NOTICE } from '@/lib/customer-auth';
import { listCustomerOrders, listCustomerRecords } from '@/lib/customer-accounts';
import { AUTH_BRAND } from '@/app/auth-shell';
import { SendVerifyButton } from './send-verify-button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your account - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  const user = await getSignedInUser();
  if (!user) redirect('/account/signin');

  const verified = verificationStatus(user.emailConfirmedAt) === 'verified';
  const records = await listCustomerRecords(user.id);
  const orders = await listCustomerOrders(user.id);

  return (
    <main
      style={{
        minHeight: '100svh',
        background: AUTH_BRAND.cream,
        color: AUTH_BRAND.ink,
        padding: '1.5rem 1.25rem 3rem',
      }}
    >
      <div style={{ maxWidth: '46rem', margin: '0 auto', display: 'grid', gap: '1.25rem' }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <span style={{ fontSize: '0.6875rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: AUTH_BRAND.inkSoft }}>
              Village Headmaster Orders
            </span>
            <h1 style={{ margin: 0, fontFamily: AUTH_BRAND.serif, fontSize: '1.75rem', lineHeight: 1.1 }}>
              Your account
            </h1>
          </div>
          <form action="/logout" method="post">
            <button
              type="submit"
              style={{
                background: 'none',
                border: `1px solid ${AUTH_BRAND.border}`,
                borderRadius: 999,
                padding: '0.375rem 0.875rem',
                fontFamily: 'inherit',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: AUTH_BRAND.ink,
                cursor: 'pointer',
              }}
            >
              Sign out
            </button>
          </form>
        </header>

        {!verified && (
          <section
            role="status"
            style={{
              display: 'grid',
              gap: '0.5rem',
              padding: '0.875rem 1rem',
              background: '#fff8e1',
              border: '1px solid #e6cf8a',
              borderRadius: 12,
            }}
          >
            <p style={{ margin: 0, fontWeight: 700, color: AUTH_BRAND.ink }}>Email not verified</p>
            <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>{UNVERIFIED_NOTICE}</p>
            <SendVerifyButton email={user.email ?? ''} />
          </section>
        )}

        <section
          style={{
            background: AUTH_BRAND.surface,
            border: `1px solid ${AUTH_BRAND.border}`,
            borderRadius: 16,
            padding: '1rem 1.125rem',
            display: 'grid',
            gap: '0.5rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Your details</h2>
          <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
            {records.length > 0
              ? `${records[0]!.name}${records[0]!.phone ? ` · ${records[0]!.phone}` : ''} · ${user.email ?? ''}`
              : `${user.email ?? ''}`}
          </p>
          {records.length > 0 && (
            <p style={{ margin: 0, fontSize: '0.75rem', color: AUTH_BRAND.inkSoft }}>
              Saved separately at each business you have ordered from ({records.length}).
            </p>
          )}
        </section>

        <section
          style={{
            background: AUTH_BRAND.surface,
            border: `1px solid ${AUTH_BRAND.border}`,
            borderRadius: 16,
            padding: '1rem 1.125rem',
            display: 'grid',
            gap: '0.75rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Your orders</h2>
          {orders.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
              No orders yet. Orders you place while signed in appear here, and stay here.
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
              {orders.map((order) => {
                const status = presentFulfilment(order.fulfilmentStatus);
                const statusUrl =
                  order.statusToken !== null && order.businessSlug !== ''
                    ? `/${order.businessSlug}/order/${order.statusToken}`
                    : null;
                const body = (
                  <span style={{ display: 'grid', gap: '0.125rem' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.875rem' }}>
                      {order.reference} · {formatNaira(order.totalKobo)}
                    </span>
                    <span style={{ fontSize: '0.8125rem', color: AUTH_BRAND.inkMuted }}>
                      {order.businessName}
                      {order.venueName ? ` · ${order.venueName}` : ''} · {status.label}
                    </span>
                    <span style={{ fontSize: '0.75rem', color: AUTH_BRAND.inkSoft }}>
                      {new Date(order.createdAt).toLocaleString()}
                    </span>
                  </span>
                );
                return (
                  <li
                    key={order.id}
                    style={{
                      border: `1px solid ${AUTH_BRAND.border}`,
                      borderRadius: 10,
                      padding: '0.625rem 0.75rem',
                    }}
                  >
                    {statusUrl !== null ? (
                      <Link href={statusUrl} style={{ textDecoration: 'none', color: 'inherit' }}>
                        {body}
                      </Link>
                    ) : (
                      body
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
