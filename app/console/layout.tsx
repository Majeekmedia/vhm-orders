/**
 * Console shell - the frame around every /console screen.
 *
 * ## Why a layout rather than a component per page
 *
 * Every console page previously wrapped itself in its own `<main>` with its own
 * `padding: '2rem'` and `maxWidth: '56rem'` or `'72rem'`. The result was screens that
 * did not line up with each other. A route layout means there is one frame, and a new
 * page gets it for free.
 *
 * ## What is NOT here
 *
 * The auth guard. Each page still calls `getConsoleContext()` and `notFound()` itself,
 * because the guard must run per-page (a layout cannot stop a page from rendering) and
 * because the permission differs per screen. The layout only paints the frame.
 *
 * ## Accessibility
 *
 * A skip link is the first focusable element: a keyboard user can jump straight to the
 * content instead of tabbing through the nav on every page (NFR-006).
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { getConsoleContext } from '@/lib/console-context';
import { primaryNavFor, consoleHomeHref, navShortLabel } from '@/lib/console-links';
import { consoleMfaRequired, getAssuranceState } from '@/lib/mfa';
import { loadNotices } from '@/lib/notices-loader';
import { ConsoleBottomNav, type BottomNavItem } from './bottom-nav';
import { ConsoleTopNav, type TopNavItem } from './top-nav';
import { ConsoleBell } from './console-bell';

export const metadata = {
  robots: { index: false, follow: false },
};

/**
 * The phone tab bar the member is allowed to use.
 *
 * The list itself comes from `primaryNavFor` - the same list the desktop header bar
 * renders - so the two presentations can never disagree about what exists, what it is
 * called, or what order it is in. The icon is decided inside `ConsoleBottomNav` (a
 * client component), because a server component cannot call a function exported from a
 * `'use client'` module.
 */
function bottomNavFor(actor: Parameters<typeof primaryNavFor>[0]): BottomNavItem[] {
  return primaryNavFor(actor).map((link) => ({
    href: link.href,
    // Short label: a 360px screen gives each tab about a sixth of the width.
    label: navShortLabel(link.href),
  }));
}

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  // `allowPendingMfa`: the layout must not redirect on its own, or the challenge page
  // (which sits under /console) would redirect to itself. Each page runs the gate.
  const context = await getConsoleContext({ allowPendingMfa: true });
  const [navItems, assurance] = await Promise.all([
    Promise.resolve(context ? bottomNavFor(context.actor) : []),
    getAssuranceState(),
  ]);

  /*
   * While a second factor is outstanding the member may only reach the challenge and
   * the security page; every other console route redirects them back to the challenge.
   * Painting navigation that leads nowhere would be offering routes that bounce, so the
   * bars are hidden until the session is at the assurance level the account requires.
   */
  const mfaPending = consoleMfaRequired(assurance);
  const navLinks: TopNavItem[] = mfaPending
    ? []
    : navItems.map((item) => ({ href: item.href, label: item.label }));

  /*
   * Where the logo goes. `/console` redirects a shift worker straight back to the board
   * they are already on, so the brand link goes to the member's real home instead - the
   * dashboard for a manager, the board for a waiter, tasks for a role with nothing else.
   */
  const homeHref = context ? consoleHomeHref(context.actor) : null;

  /*
   * Open-task notices for the header bell. Only loaded when the context exists (a
   * signed-out request has nothing to count). The payload is handed to the client
   * component as the first render, then it polls the same loader.
   */
  const notices = context ? await loadNotices(context) : { count: 0, notices: [] };
  const navWithBadges = mfaPending
    ? []
    : navItems.map((item) =>
        item.href === '/console/tasks' && notices.count > 0
          ? { ...item, badge: notices.count }
          : item,
      );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a
        href="#console-content"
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
          background: 'var(--color-primary)',
          color: '#ffffff',
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <div
          style={{
            maxWidth: 'var(--console-max-width)',
            margin: '0 auto',
            padding: 'var(--space-3) var(--space-6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-4)',
          }}
        >
          <Link
            href={homeHref ?? '/console'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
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
              <span
                style={{
                  fontWeight: 'var(--weight-bold)',
                  fontSize: 'var(--text-md)',
                  letterSpacing: '-0.01em',
                }}
              >
                Village Headmaster
              </span>
              <span
                style={{
                  fontSize: '0.625rem',
                  letterSpacing: '0.14em',
                  textTransform: 'uppercase',
                  color: '#e8cf7a',
                }}
              >
                Orders
              </span>
            </span>
          </Link>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            {context !== null && <ConsoleBell initial={notices} />}
            {context !== null && (
              <Link
                href="/console/security"
                className="focus-ring"
                style={{
                  borderRadius: 'var(--radius-full)',
                  padding: 'var(--space-1) var(--space-3)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 'var(--weight-semibold)',
                  color: '#ffffff',
                  textDecoration: 'none',
                  border: '1px solid rgba(255,255,255,0.3)',
                  whiteSpace: 'nowrap',
                }}
              >
                Security
              </Link>
            )}
            <form action="/logout" method="post">
            <button
              type="submit"
              className="focus-ring"
              style={{
                background: 'none',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: 'var(--radius-full)',
                padding: 'var(--space-1) var(--space-3)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--weight-semibold)',
                color: '#ffffff',
                cursor: 'pointer',
              }}
            >
              Sign out
            </button>
          </form>
          </div>
        </div>

        {/* The desktop primary bar. Same list the phone tab bar renders, from
            `primaryNavFor`, so the two presentations cannot disagree. */}
        <ConsoleTopNav items={navLinks} />
      </header>

      <main
        id="console-content"
        style={{
          flex: 1,
          width: '100%',
          maxWidth: 'var(--console-max-width)',
          margin: '0 auto',
          padding: 'var(--space-6) var(--space-5)',
          display: 'grid',
          /* Explicit minmax(0, 1fr): an implicit auto track sizes to the widest child
           * and pushes the page wider than a 360px phone. */
          gridTemplateColumns: 'minmax(0, 1fr)',
          alignContent: 'start',
        }}
      >
        {children}
      </main>

      {/* Mobile-only bottom tab bar. Empty when signed out (no actor to gate on). */}
      <ConsoleBottomNav items={navWithBadges} />
    </div>
  );
}
