/**
 * Customer account shell (2026-12-24).
 *
 * The customer account pages used to be a bare cream page with hand-rolled borders,
 * which looked like a different product next to the owner/staff console and the admin
 * console. This mirrors them exactly:
 *
 *   - Deep navy header band with the official crest, an eyebrow, a serif title and a
 *     subtitle.
 *   - The same header holds the section tabs (Overview / Orders / Details) as a row of
 *     pill links on wider screens, and a Sign out button (POST form, never a GET link).
 *   - A warm cream body with white cards supplied by the page, using the shared UI kit.
 *   - A skip link first in the tab order (NFR-006).
 *
 * Deliberately NOT a client component, so server pages can render it and slot client
 * controls (send-verify button, forms) into `children`.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ACCOUNT_EYEBROW, ACCOUNT_HEADER_LINK, ACCOUNT_UI } from './account-ui';
import { AccountTabs } from './account-tabs';
import { AccountBottomNav } from './account-bottom-nav';

interface AccountShellProps {
  readonly title: string;
  readonly eyebrow?: string | undefined;
  readonly subtitle?: string | undefined;
  /** The signed-in email, shown under the title. */
  readonly email?: string | undefined;
  /** Show the section tabs / bottom nav (off for e.g. the verify page). */
  readonly showNav?: boolean | undefined;
  readonly children: ReactNode;
}

export function AccountShell({
  title,
  eyebrow = 'Your account',
  subtitle,
  email,
  showNav = true,
  children,
}: AccountShellProps) {
  return (
    <div style={{ minHeight: '100svh', display: 'flex', flexDirection: 'column', background: ACCOUNT_UI.cream }}>
      <a
        href="#account-content"
        className="focus-ring"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: 'var(--space-2)',
          padding: 'var(--space-2) var(--space-3)',
          background: 'var(--color-primary)',
          color: 'var(--color-on-primary)',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-base)',
          textDecoration: 'none',
          zIndex: 100,
        }}
      >
        Skip to content
      </a>

      <header
        style={{
          position: 'relative',
          background: ACCOUNT_UI.navy,
          color: '#ffffff',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <div
            style={{
              position: 'absolute',
              top: '-70%',
              right: '2%',
              width: '26rem',
              height: '26rem',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(47,158,106,0.38) 0%, rgba(47,158,106,0) 68%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              bottom: '-90%',
              left: '-4%',
              width: '20rem',
              height: '20rem',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(201,162,39,0.28) 0%, rgba(201,162,39,0) 68%)',
            }}
          />
        </div>

        <div
          style={{
            position: 'relative',
            maxWidth: 'var(--console-max-width)',
            margin: '0 auto',
            padding: '1rem 1.25rem 1.25rem',
            display: 'grid',
            gap: '0.875rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '1rem',
              flexWrap: 'wrap',
            }}
          >
            <Link
              href="/account"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.625rem',
                textDecoration: 'none',
                color: '#ffffff',
              }}
            >
              <img
                src="/brand/EmeraldgreenCrest_Logo_icon.webp"
                alt="Village Headmaster"
                width={32}
                height={32}
                style={{ width: '2rem', height: '2rem', objectFit: 'contain', display: 'block' }}
              />
              <span style={{ display: 'grid', lineHeight: 1.1 }}>
                <span style={{ fontSize: '0.9375rem', fontWeight: 700, letterSpacing: '-0.01em' }}>
                  Village Headmaster
                </span>
                <span
                  style={{
                    fontSize: '0.625rem',
                    color: ACCOUNT_UI.goldSoft,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                  }}
                >
                  Orders
                </span>
              </span>
            </Link>

            <form action="/logout" method="post" style={{ margin: 0 }}>
              <button type="submit" className="focus-ring" style={ACCOUNT_HEADER_LINK}>
                Sign out
              </button>
            </form>
          </div>

          <div style={{ display: 'grid', gap: '0.375rem' }}>
            <p style={ACCOUNT_EYEBROW}>{eyebrow}</p>
            <h1
              style={{
                margin: 0,
                fontFamily: ACCOUNT_UI.serif,
                fontSize: 'clamp(1.5rem, 4vw, 2rem)',
                lineHeight: 1.1,
                letterSpacing: '-0.01em',
                fontWeight: 700,
              }}
            >
              {title}
            </h1>
            {subtitle !== undefined && (
              <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.5, color: '#cfdfe7', maxWidth: '42rem' }}>
                {subtitle}
              </p>
            )}
            {email !== undefined && (
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#9fb0bb' }}>Signed in as {email}</p>
            )}
          </div>

          {showNav && <AccountTabs />}
        </div>
      </header>

      <style>{`
        .account-tabs { display: flex; gap: 0.25rem; flex-wrap: wrap; }
        .account-tab {
          display: inline-flex; align-items: center;
          padding: 0.5rem 0.875rem; border-radius: 999px;
          font-size: 0.8125rem; font-weight: 600; text-decoration: none;
          color: #cfdfe7; border: 1px solid transparent;
          transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
        }
        .account-tab:hover { background: rgba(255,255,255,0.08); color: #ffffff; }
        .account-tab[aria-current="page"] {
          background: rgba(255,255,255,0.12); color: #ffffff;
          border-color: rgba(232,207,122,0.55);
        }
        @media (prefers-reduced-motion: reduce) { .account-tab { transition: none !important; } }
      `}</style>

      <main
        id="account-content"
        style={{
          flex: 1,
          width: '100%',
          maxWidth: 'var(--console-max-width)',
          margin: '0 auto',
          padding: 'var(--space-6) var(--space-5)',
          display: 'grid',
          /* Explicit minmax(0, 1fr) track: an implicit `auto` column sizes to the widest
           * child (a long email, a wide table) and pushes the page wider than a 360px
           * phone. Constrained, children get `min-width: 0` and wrap instead. */
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: 'var(--space-5)',
          alignContent: 'start',
        }}
      >
        {children}
      </main>

      {showNav && <AccountBottomNav />}
    </div>
  );
}
