/**
 * Shared frame for the public auth pages: login, signup, forgot/reset password,
 * invite acceptance.
 *
 * ## Why one shell
 *
 * These pages used to be three different designs (plain grey sheets, cream pages,
 * white cards) - the same platform looking like three products. This mirrors the
 * marketing landing (app/marketing-landing.tsx) so signing in reads as the same site:
 *
 *   - Deep navy header band with the official crest and slowly drifting emerald/gold
 *     glow blobs, exactly the landing hero's background treatment.
 *   - Warm cream body (#f8f3eb) below, serif display heading, emerald + gold accents
 *     sampled from the crest.
 *   - The content sits in one white card on the cream canvas.
 *   - Motion is CSS-only and fully disabled under prefers-reduced-motion.
 *
 * Kept as a plain React component (no client hooks) so server pages can render it and
 * client forms slot into `children`.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import { InstallPrompt } from '@/components/install-prompt';

export const AUTH_BRAND = {
  navy: '#0e1925',
  navySoft: '#16283a',
  cream: '#f8f3eb',
  surface: '#ffffff',
  border: '#e9e0d2',
  ink: '#1e160c',
  inkMuted: '#5c503d',
  inkSoft: '#8a7a62',
  emerald: '#2f9e6a',
  emeraldDeep: '#1f6f4a',
  gold: '#c9a227',
  goldSoft: '#e8cf7a',
  sans: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
} as const;

const CSS = `
  @keyframes au-fade-up { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes au-drift-a { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(22px,-16px) scale(1.08); } }
  @keyframes au-drift-b { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(-18px,14px) scale(1.06); } }
  .au-fade { animation: au-fade-up 650ms ease both; }
  .au-fade-1 { animation-delay: 70ms; }
  .au-drift-a { animation: au-drift-a 12s ease-in-out infinite; }
  .au-drift-b { animation: au-drift-b 15s ease-in-out infinite; }
  .au-link { transition: color 180ms ease; }
  .au-link:hover { color: #2f9e6a; }
  .au-btn { transition: transform 160ms ease, box-shadow 200ms ease, background-color 200ms ease; }
  .au-btn:hover { transform: translateY(-2px); box-shadow: 0 12px 24px rgba(14,25,37,0.18); }
  .au-btn:active { transform: translateY(0); box-shadow: none; }
  @media (prefers-reduced-motion: reduce) {
    .au-fade, .au-drift-a, .au-drift-b { animation: none !important; }
    .au-btn { transition: none !important; }
  }
`;

interface AuthShellProps {
  /** Serif headline in the navy band. */
  readonly title: string;
  /** One-line supporting sentence under the title. */
  readonly subtitle?: string | undefined;
  /** Constrain the card: narrow for a single form, wide for the signup form. */
  readonly wide?: boolean;
  readonly children: ReactNode;
  /** Rendered under the card (back links, "already have an account", etc.). */
  readonly footer?: ReactNode;
}

export function AuthShell({ title, subtitle, wide = false, children, footer }: AuthShellProps) {
  const maxWidth = wide ? '46rem' : '28rem';

  return (
    <main
      style={{
        minHeight: '100svh',
        display: 'flex',
        flexDirection: 'column',
        background: AUTH_BRAND.cream,
        color: AUTH_BRAND.ink,
        fontFamily: AUTH_BRAND.sans,
        lineHeight: 1.5,
      }}
    >
      <style>{CSS}</style>

      {/* Navy band - the landing hero's treatment, condensed to a header. */}
      <header
        style={{
          position: 'relative',
          background: AUTH_BRAND.navy,
          color: '#ffffff',
          overflow: 'hidden',
        }}
      >
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <div
            className="au-drift-a"
            style={{
              position: 'absolute',
              top: '-70%',
              right: '4%',
              width: '26rem',
              height: '26rem',
              borderRadius: '50%',
              background:
                'radial-gradient(circle, rgba(47,158,106,0.42) 0%, rgba(47,158,106,0) 68%)',
              filter: 'blur(10px)',
            }}
          />
          <div
            className="au-drift-b"
            style={{
              position: 'absolute',
              bottom: '-90%',
              left: '-4%',
              width: '22rem',
              height: '22rem',
              borderRadius: '50%',
              background:
                'radial-gradient(circle, rgba(201,162,39,0.30) 0%, rgba(201,162,39,0) 68%)',
              filter: 'blur(10px)',
            }}
          />
        </div>

        <div
          style={{
            position: 'relative',
            maxWidth: '72rem',
            margin: '0 auto',
            padding: '1.125rem 1.25rem 2rem',
            display: 'grid',
            gap: '1rem',
          }}
        >
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.625rem',
              textDecoration: 'none',
              color: '#ffffff',
              justifySelf: 'start',
            }}
          >
            <img
              src="/brand/EmeraldgreenCrest_Logo_icon.webp"
              alt="Village Headmaster"
              width={36}
              height={36}
              style={{ width: '2.25rem', height: '2.25rem', objectFit: 'contain', display: 'block' }}
            />
            <span style={{ display: 'grid', lineHeight: 1.1 }}>
              <span style={{ fontSize: '0.9375rem', fontWeight: 700, letterSpacing: '-0.01em' }}>
                Village Headmaster
              </span>
              <span
                style={{
                  fontSize: '0.6875rem',
                  color: AUTH_BRAND.goldSoft,
                  letterSpacing: '0.14em',
                  textTransform: 'uppercase',
                }}
              >
                Orders
              </span>
            </span>
          </Link>

          <div className="au-fade" style={{ display: 'grid', gap: '0.5rem', maxWidth: '38rem' }}>
            <h1
              style={{
                margin: 0,
                fontFamily: AUTH_BRAND.serif,
                fontSize: 'clamp(1.625rem, 4vw, 2.25rem)',
                lineHeight: 1.1,
                letterSpacing: '-0.01em',
                fontWeight: 700,
              }}
            >
              {title}
            </h1>
            {subtitle !== undefined && (
              <p style={{ margin: 0, fontSize: '0.9375rem', lineHeight: 1.55, color: '#d7e0e6' }}>
                {subtitle}
              </p>
            )}
          </div>
        </div>
      </header>

      {/* Cream body with the white card. */}
      <div
        style={{
          flex: 1,
          width: '100%',
          maxWidth: '72rem',
          margin: '0 auto',
          padding: '1.75rem 1.25rem 3rem',
          display: 'grid',
          justifyItems: 'center',
          alignContent: 'start',
        }}
      >
        <div
          className="au-fade au-fade-1"
          style={{
            width: '100%',
            maxWidth,
            background: AUTH_BRAND.surface,
            border: `1px solid ${AUTH_BRAND.border}`,
            borderRadius: 16,
            padding: wide ? '1.5rem' : '1.75rem',
            boxShadow: '0 18px 40px rgba(14,25,37,0.08)',
          }}
        >
          {children}
        </div>

        {footer !== undefined && (
          <div style={{ marginTop: '1.25rem', fontSize: '0.8125rem', color: AUTH_BRAND.inkMuted }}>
            {footer}
          </div>
        )}
      </div>

      <footer
        style={{
          borderTop: `1px solid ${AUTH_BRAND.border}`,
          padding: '1rem 1.25rem 1.5rem',
        }}
      >
        <div
          style={{
            maxWidth: '72rem',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            fontSize: '0.75rem',
            color: AUTH_BRAND.inkSoft,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <img
              src="/brand/EmeraldgreenCrest_Logo_icon.webp"
              alt=""
              width={22}
              height={22}
              style={{ width: '1.375rem', height: '1.375rem', objectFit: 'contain', display: 'block' }}
            />
            Powered by <strong style={{ color: AUTH_BRAND.ink }}>Village Headmaster</strong>
          </span>
          <span style={{ display: 'flex', gap: '1rem' }}>
            <Link href="/signup" className="au-link" style={{ color: AUTH_BRAND.inkSoft, textDecoration: 'none' }}>
              Get started
            </Link>
            <Link href="/login" className="au-link" style={{ color: AUTH_BRAND.inkSoft, textDecoration: 'none' }}>
              Sign in
            </Link>
          </span>
        </div>
      </footer>
      <InstallPrompt />
    </main>
  );
}

/** Input style matching the landing: warm white field, ink border, emerald focus. */
export const authInputStyle: React.CSSProperties = {
  padding: '0.6875rem 0.8125rem',
  border: `1px solid #d8cdbc`,
  borderRadius: 8,
  fontSize: '1rem',
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: AUTH_BRAND.sans,
  color: AUTH_BRAND.ink,
  background: '#fffdf9',
};

/** Emerald primary button carrying the landing's lift-on-hover motion. */
export const authButtonStyle: React.CSSProperties = {
  padding: '0.8125rem 1.25rem',
  background: AUTH_BRAND.emerald,
  color: '#ffffff',
  border: 'none',
  borderRadius: 10,
  fontSize: '0.9375rem',
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: AUTH_BRAND.sans,
  letterSpacing: '0.01em',
};

export const authLabelStyle: React.CSSProperties = {
  fontSize: '0.8125rem',
  fontWeight: 700,
  color: AUTH_BRAND.ink,
  letterSpacing: '0.01em',
};
