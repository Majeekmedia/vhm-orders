/**
 * Branded 404 for an unknown path (a mistyped slug, or a deleted business's site).
 *
 * The Next.js default is a bare black-on-white "404 This page could not be found",
 * which looks like a broken deployment rather than a real product. This one matches
 * the landing page: cream canvas, serif heading, the VHM crest, and the two useful
 * ways forward (back to the platform, or sign in to a console they already own).
 *
 * It deliberately does NOT say "no tenant with that slug exists": a 404 must not
 * confirm whether a business ever existed at this address.
 */

import Link from 'next/link';

const CREAM = '#f8f3eb';
const INK = '#1e160c';
const INK_MUTED = '#5c503d';
const EMERALD = '#2f9e6a';
const EMERALD_DEEP = '#1f6f4a';
const SERIF = 'Georgia, "Times New Roman", serif';

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: '100svh',
        display: 'grid',
        placeItems: 'center',
        background: CREAM,
        color: INK,
        padding: '2rem 1.25rem',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        lineHeight: 1.5,
      }}
    >
      <div style={{ maxWidth: '30rem', textAlign: 'center', display: 'grid', gap: '1rem', justifyItems: 'center' }}>
        <img
          src="/brand/EmeraldgreenCrest_Logo_icon.webp"
          alt="Village Headmaster"
          width={56}
          height={56}
          style={{ width: '3.5rem', height: '3.5rem', objectFit: 'contain', display: 'block' }}
        />

        <p
          style={{
            margin: 0,
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: EMERALD_DEEP,
          }}
        >
          Page not found
        </p>

        <h1
          style={{
            margin: 0,
            fontFamily: SERIF,
            fontSize: 'clamp(1.625rem, 4vw, 2.125rem)',
            lineHeight: 1.1,
            letterSpacing: '-0.01em',
          }}
        >
          We could not find that page
        </h1>

        <p style={{ margin: 0, fontSize: '0.9375rem', lineHeight: 1.6, color: INK_MUTED }}>
          The address may be mistyped, or the page may have moved. If you scanned a QR code at a
          table, ask a member of staff for the current code.
        </p>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.25rem' }}>
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '0.8125rem 1.25rem',
              borderRadius: 10,
              background: EMERALD,
              color: '#ffffff',
              textDecoration: 'none',
              fontSize: '0.9375rem',
              fontWeight: 700,
            }}
          >
            Go to the homepage
          </Link>
          <Link
            href="/login"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '0.8125rem 1.25rem',
              borderRadius: 10,
              border: '1px solid #d8cdbc',
              color: INK,
              textDecoration: 'none',
              fontSize: '0.9375rem',
              fontWeight: 600,
            }}
          >
            Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
