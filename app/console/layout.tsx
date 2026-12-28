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
import './console.css';
import { getConsoleContext } from '@/lib/console-context';
import { canOpenConsolePage, consoleHomeHref, consoleShowsOverview, navShortLabel } from '@/lib/console-links';
import { CONSOLE_NAV_GROUPS, consolePageMeta } from '@/lib/console-map';
import { consoleMfaRequired, getAssuranceState } from '@/lib/mfa';
import { loadNotices } from '@/lib/notices-loader';
import {
  ConsoleBottomNav,
  ConsoleBrand,
  ConsoleHeaderActions,
  ConsoleSidebar,
  type ConsoleNavLink,
  type ConsoleNavSection,
} from './console-nav';
import { ConsoleBell } from './console-bell';

export const metadata = {
  robots: { index: false, follow: false },
};

/**
 * The phone tab bar: the screens a working day actually needs.
 *
 * Short labels only - a tab gets about a fifth of a 360px screen, so "Venues and QR
 * codes" would wrap and push its icon out of the bar. The long name stays on the page.
 */
const BOTTOM_NAV_HREFS: readonly string[] = [
  '/console/orders',
  '/console/tasks',
  '/console/menu',
  '/console/venues',
  '/console/reports',
];

/**
 * The full link list for this member, grouped for the sidebar and the drawer.
 *
 * A link is only included when the target page's own guard would pass - the same
 * `canOpenConsolePage` map the pages themselves enforce. A heading with no surviving
 * links is dropped rather than rendered empty.
 */
function navSectionsFor(actor: Parameters<typeof canOpenConsolePage>[0]): ConsoleNavSection[] {
  const sections: ConsoleNavSection[] = [];

  for (const group of CONSOLE_NAV_GROUPS) {
    const links: ConsoleNavLink[] = [];
    for (const href of group.hrefs) {
      if (!canOpenConsolePage(actor, href)) continue;
      links.push({ href, label: navShortLabel(href), icon: consolePageMeta(href).icon });
    }
    if (links.length > 0) sections.push({ title: group.title, links });
  }

  /*
   * "Console overview" is the home screen, not a section: the brand link in the sidebar
   * (and the logo in the header) already goes there, so it does not need a row. It is
   * also never offered to a member who gets no dashboard - `/console` would redirect
   * them straight back to the board they are already on.
   */
  return sections;
}

/** The bottom bar: at most five tabs, the same permission gate as the sidebar. */
function bottomNavFor(
  actor: Parameters<typeof canOpenConsolePage>[0],
  notices: number,
): ConsoleNavLink[] {
  const items: ConsoleNavLink[] = [];

  for (const href of BOTTOM_NAV_HREFS) {
    // Reports is the owner's dashboard: a shift worker is redirected off it.
    if (href === '/console/reports' && !consoleShowsOverview(actor)) continue;
    if (!canOpenConsolePage(actor, href)) continue;
    items.push({
      href,
      label: navShortLabel(href),
      icon: consolePageMeta(href).icon,
      ...(href === '/console/tasks' && notices > 0 ? { badge: notices } : {}),
    });
  }

  return items;
}

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  // `allowPendingMfa`: the layout must not redirect on its own, or the challenge page
  // (which sits under /console) would redirect to itself. Each page runs the gate.
  const context = await getConsoleContext({ allowPendingMfa: true });
  const assurance = await getAssuranceState();

  /*
   * While a second factor is outstanding the member may only reach the challenge and
   * the security page; every other console route redirects them back to the challenge.
   * Painting navigation that leads nowhere would be offering routes that bounce, so the
   * bars are hidden until the session is at the assurance level the account requires.
   */
  const mfaPending = consoleMfaRequired(assurance);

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

  const sections = context !== null && !mfaPending ? navSectionsFor(context.actor) : [];
  const bottomLinks =
    context !== null && !mfaPending ? bottomNavFor(context.actor, notices.count) : [];

  return (
    <div className="vhm-console">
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

      <div className="vhc-shell">
        {/* Desktop rail: hidden below 64rem, where the drawer and bottom bar take over. */}
        {context !== null && !mfaPending && (
          <ConsoleSidebar
            sections={sections}
            homeHref={homeHref ?? '/console'}
            businessName={context.business.name}
          />
        )}

        <div className="vhc-main">
          <header className="vhc-topbar">
            <div className="vhc-topbar-inner">
              <Link href={homeHref ?? '/console'} className="vhc-brand focus-ring">
                <ConsoleBrand compact />
              </Link>

              {context !== null ? (
                <ConsoleHeaderActions
                  bell={<ConsoleBell initial={notices} />}
                  sections={sections}
                  homeHref={homeHref ?? '/console'}
                  businessName={context.business.name}
                  memberEmail={context.email ?? null}
                  showSignedIn
                />
              ) : (
                /* Signed out: the only useful action is the way out. */
                <form action="/logout" method="post" style={{ margin: 0 }}>
                  <button
                    type="submit"
                    className="focus-ring"
                    style={{
                      minHeight: '2.25rem',
                      padding: '0 0.875rem',
                      background: 'none',
                      border: '1px solid rgba(255,255,255,0.28)',
                      borderRadius: 'var(--radius-full)',
                      fontFamily: 'inherit',
                      fontSize: '0.8125rem',
                      fontWeight: 600,
                      color: '#ffffff',
                      cursor: 'pointer',
                    }}
                  >
                    Sign out
                  </button>
                </form>
              )}
            </div>
          </header>

          <main id="console-content" className="vhc-content">
            {children}
          </main>
        </div>
      </div>

      {/* Phone / tablet tab bar. Empty when signed out, or while a second factor is pending. */}
      <ConsoleBottomNav links={bottomLinks} />
    </div>
  );
}
