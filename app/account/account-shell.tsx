/**
 * Customer account shell (2026-12-24, restyled 2026-12-31).
 *
 * The signed-in account area is the third place a person meets Village Headmaster -
 * after the owner/staff console and the platform admin console - so it now wears the
 * same identity: a deep forest-green band with the crest, emerald action, off-white
 * page, navy ink, 16px radii. The tokens live in `account.css`, bound to the
 * `.vhm-account` wrapper here, NOT to `:root`.
 *
 * ## The storefront is NOT this surface
 *
 * `/<slug>` and `/t/**` are the customer MENU and are white-label: each business's own
 * published colours (FR-007). Nothing here touches them.
 *
 * ## Layout
 *
 *   - green band: crest + wordmark, Sign out (POST form, never a GET link), the
 *     eyebrow, the page H1, a subtitle, the signed-in email, and the section tabs
 *     (Overview / Orders / Details) on wider screens;
 *   - a fixed bottom tab bar on a phone (the tabs are hidden there);
 *   - the body, with a bottom padding that clears the tab bar.
 *
 * A skip link is first in the tab order (NFR-006). Server component: client controls
 * slot into `children`.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import './account.css';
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
    <div className="vhm-account">
      <a
        href="#account-content"
        className="focus-ring"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: 'var(--space-2)',
          padding: 'var(--space-2) var(--space-3)',
          background: 'var(--vhu-primary)',
          color: 'var(--vhu-on-primary)',
          borderRadius: 'var(--vhu-radius-md)',
          fontSize: 'var(--text-base)',
          textDecoration: 'none',
          zIndex: 100,
        }}
      >
        Skip to content
      </a>

      <header className="vhu-band">
        <div className="vhu-band-inner">
          <div className="vhu-band-row">
            <Link href="/account" className="vhu-brand">
              <img
                src="/brand/EmeraldgreenCrest_Logo_icon.webp"
                alt=""
                width={32}
                height={32}
                className="vhu-brand-mark"
              />
              <span className="vhu-brand-text">
                <span className="vhu-brand-name">Village Headmaster</span>
                <span className="vhu-brand-tag">Orders</span>
              </span>
            </Link>

            <form action="/logout" method="post" style={{ margin: 0 }}>
              <button type="submit" className="vhu-pill">
                Sign out
              </button>
            </form>
          </div>

          <div style={{ display: 'grid', gap: '0.375rem' }}>
            <p className="vhu-eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {subtitle !== undefined && <p className="vhu-band-sub">{subtitle}</p>}
            {email !== undefined && <p className="vhu-band-email">Signed in as {email}</p>}
          </div>

          {showNav && <AccountTabs />}
        </div>
      </header>

      <main id="account-content" className="vhu-body">
        {children}
      </main>

      {showNav && <AccountBottomNav />}
    </div>
  );
}
