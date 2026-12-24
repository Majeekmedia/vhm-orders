/**
 * Shared frame for the platform console pages (/admin, /admin/businesses/new,
 * /admin/payouts).
 *
 * Mirrors the marketing landing: a navy band with the official Village Headmaster
 * crest, a serif title, then a warm cream page holding white cards. That makes the
 * admin area read as the same product rather than a bare internal tool.
 *
 * Deliberately NOT a client component: server pages render it and client controls
 * (approve buttons, status toggles) slot into `children`.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ADMIN_UI } from './admin-ui';

interface AdminShellProps {
  readonly title: string;
  /** Small uppercase label above the title. */
  readonly eyebrow?: string;
  readonly subtitle?: string;
  /** Email of the signed-in admin, shown in the header. */
  readonly email?: string;
  /** Header actions (payouts link, two-factor link, sign out). */
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  /** Constrain the body width. Defaults to a comfortable dashboard column. */
  readonly width?: string;
}

export function AdminShell({
  title,
  eyebrow = 'Platform console',
  subtitle,
  email,
  actions,
  children,
  width = '90rem',
}: AdminShellProps) {
  return (
    <main
      style={{
        minHeight: '100svh',
        background: ADMIN_UI.cream,
        color: ADMIN_UI.ink,
        fontFamily: ADMIN_UI.sans,
        paddingBottom: '3rem',
      }}
    >
      <header
        style={{
          position: 'relative',
          background: ADMIN_UI.navy,
          color: '#ffffff',
          overflow: 'hidden',
          marginBottom: '1.75rem',
        }}
      >
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <div
            style={{
              position: 'absolute',
              top: '-70%',
              right: '2%',
              width: '28rem',
              height: '28rem',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(47,158,106,0.38) 0%, rgba(47,158,106,0) 68%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              bottom: '-90%',
              left: '-4%',
              width: '22rem',
              height: '22rem',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(201,162,39,0.28) 0%, rgba(201,162,39,0) 68%)',
            }}
          />
        </div>

        <div
          style={{
            position: 'relative',
            maxWidth: width,
            margin: '0 auto',
            padding: '1.125rem 1.25rem 1.5rem',
            display: 'grid',
            gap: '1rem',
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
              href="/admin"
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
                    color: ADMIN_UI.gold,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                  }}
                >
                  Orders Admin
                </span>
              </span>
            </Link>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {actions}
              {/* Always available: the admin console had no way out at all, so an admin who
                  needed to switch to an owner account was stuck. POST, not a GET link. */}
              <form action="/logout" method="post" style={{ margin: 0 }}>
                <button
                  type="submit"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '0.4375rem 0.8125rem',
                    borderRadius: 999,
                    border: '1px solid rgba(255,255,255,0.28)',
                    background: 'none',
                    color: '#ffffff',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Sign out
                </button>
              </form>
            </div>
          </div>

          <div style={{ display: 'grid', gap: '0.375rem' }}>
            <p
              style={{
                margin: 0,
                fontSize: '0.6875rem',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: ADMIN_UI.gold,
              }}
            >
              {eyebrow}
            </p>
            <h1
              style={{
                margin: 0,
                fontFamily: ADMIN_UI.serif,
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
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#9fb0bb' }}>
                Signed in as {email}
              </p>
            )}
          </div>
        </div>
      </header>

      <div
        style={{
          maxWidth: width,
          margin: '0 auto',
          padding: '0 1.25rem',
          display: 'grid',
          gap: '1.75rem',
        }}
      >
        {children}
      </div>
    </main>
  );
}

/** A pill-style header link used in the admin band. */
export const ADMIN_HEADER_LINK: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '0.4375rem 0.8125rem',
  borderRadius: 999,
  border: '1px solid rgba(255,255,255,0.28)',
  color: '#ffffff',
  textDecoration: 'none',
  fontSize: '0.8125rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
};

/** A solid emerald action link (the primary action in a section). */
export const ADMIN_PRIMARY_LINK: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.375rem',
  padding: '0.5625rem 1rem',
  background: ADMIN_UI.emerald,
  color: '#ffffff',
  borderRadius: 8,
  fontSize: '0.8125rem',
  fontWeight: 700,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};
