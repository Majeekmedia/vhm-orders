/**
 * The page a guest sees when a business is suspended or not open yet (FR-003).
 *
 * ## Why this exists instead of a 404
 *
 * FR-003: a suspended business gives "a clear message". A guest who scanned a table
 * sticker, or followed a link from Instagram, cannot tell a 404 from a broken link or a
 * dead internet connection. So this says who the business is, that it is not taking
 * orders right now, and that nothing they did caused it.
 *
 * ## What it deliberately does not say
 *
 * It never shows the reason a platform admin gave, never mentions "suspended" as a
 * judgement, and never says when the business might return. The applicant might simply
 * be closed for the night, or between owners. The business's name is the only fact.
 *
 * ## It is a page, not a redirect
 *
 * A redirect would change the address, so a bookmark or a re-shared link would stop
 * working. Rendering in place keeps the URL the guest arrived at and lets a refresh
 * succeed the moment the business is unsuspended.
 */

import type { ReactNode } from 'react';

export function NotTakingOrders({
  businessName,
  reason,
}: {
  businessName: string | null;
  reason: 'suspended' | 'pending';
}): ReactNode {
  const title =
    reason === 'pending' ? `${businessName ?? 'This business'} is not open yet` : 'Not taking orders right now';

  return (
    <main
      style={{
        minHeight: '100svh',
        display: 'grid',
        placeItems: 'center',
        padding: '2rem 1.25rem',
        background: '#f8f3eb',
        color: '#1e160c',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
      }}
    >
      <div style={{ maxWidth: '26rem', textAlign: 'center', display: 'grid', gap: '0.75rem' }}>
        <div
          aria-hidden
          style={{
            width: 56,
            height: 56,
            margin: '0 auto',
            borderRadius: '50%',
            background: '#efe7d9',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#8a7a62" strokeWidth="1.75" aria-hidden>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.5v5l3 2" strokeLinecap="round" />
          </svg>
        </div>

        <h1 style={{ margin: 0, fontSize: '1.375rem', lineHeight: 1.25 }}>{title}</h1>

        <p style={{ margin: 0, fontSize: '0.9375rem', lineHeight: 1.55, color: '#5c503d' }}>
          {reason === 'pending'
            ? 'This business is still being set up. Please check back soon.'
            : 'This business is not accepting orders at the moment. Please check back soon, or ask a member of staff.'}
        </p>

        {businessName !== null && reason === 'suspended' && (
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: '#8a7a62' }}>
            {businessName}
          </p>
        )}
      </div>
    </main>
  );
}
