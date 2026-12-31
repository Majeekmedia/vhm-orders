/**
 * Shared frame for the platform console pages (/admin, /admin/businesses/new,
 * /admin/payouts).
 *
 * ## The redesign (2026-12-31)
 *
 * The admin console now wears the same visual identity as the owner and staff
 * console - deep forest green band, emerald action, off-white page, navy ink - so the
 * platform reads as one product rather than three tools. The tokens live in
 * `admin.css`, bound to the `.vhm-admin` wrapper here, NOT to `:root`, so the console
 * and the customer storefront keep their own palettes.
 *
 * Admin keeps its own density: this is a data-first internal tool, so the cards are
 * tighter than the owner dashboard's and the type is smaller.
 *
 * ## Why a nav now lives in the shell
 *
 * Payouts and New business were reachable only from buttons inside the dashboard
 * body, and the only way back was a "Back to console" pill each page had to remember
 * to render. A short top nav - Console, Payouts, New business - means every admin
 * page is one click from every other, and the current one is marked `aria-current`.
 *
 * Deliberately NOT a client component: server pages render it and client controls
 * (approve buttons, status toggles) slot into `children`.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import './admin.css';

interface AdminShellProps {
  readonly title: string;
  /** Small uppercase label above the title. */
  readonly eyebrow?: string;
  readonly subtitle?: string;
  /** Email of the signed-in admin, shown in the header. */
  readonly email?: string;
  /** Header actions (payouts link, two-factor link). */
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  /** Constrain the body width. Defaults to a comfortable dashboard column. */
  readonly width?: string;
  /** The href of the page being rendered, used to mark the current nav item. */
  readonly current?: string;
}

interface NavItem {
  readonly href: string;
  readonly label: string;
}

/** The admin destinations. Order matters: review first, then money. */
const ADMIN_NAV: readonly NavItem[] = [
  { href: '/admin', label: 'Console' },
  { href: '/admin/payouts', label: 'Payouts' },
  { href: '/admin/businesses/new', label: 'New business' },
];

export function AdminShell({
  title,
  eyebrow = 'Platform console',
  subtitle,
  email,
  actions,
  children,
  width = '90rem',
  current,
}: AdminShellProps) {
  return (
    <div className="vhm-admin">
      <header className="vha-topbar">
        <div className="vha-topbar-inner" style={{ maxWidth: width }}>
          <Link href="/admin" className="vha-brand">
            <img
              src="/brand/EmeraldgreenCrest_Logo_icon.webp"
              alt=""
              width={36}
              height={36}
              className="vha-brand-mark"
            />
            <span className="vha-brand-text">
              <span className="vha-brand-name">Village Headmaster</span>
              <span className="vha-brand-tag">Orders Admin</span>
            </span>
          </Link>

          <nav aria-label="Admin sections" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {ADMIN_NAV.map((item) => {
              const active = current === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className="vha-pill"
                  style={
                    active
                      ? { background: 'rgba(255,255,255,0.16)', borderColor: 'rgba(255,255,255,0.55)' }
                      : undefined
                  }
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="vha-topbar-actions">
            {actions}
            {/* Always available: the admin console had no way out at all, so an admin who
                needed to switch to an owner account was stuck. POST, not a GET link. */}
            <form action="/logout" method="post" style={{ margin: 0 }}>
              <button type="submit" className="vha-pill">
                Sign out
              </button>
            </form>
          </div>
        </div>

        <div className="vha-page-head" style={{ maxWidth: width }}>
          <p className="vha-eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {subtitle !== undefined && <p>{subtitle}</p>}
          {email !== undefined && <p className="vha-signed-in">Signed in as {email}</p>}
        </div>
      </header>

      <div className="vha-body" style={{ maxWidth: width }}>
        {children}
      </div>
    </div>
  );
}

/** A pill-style header link used in the admin band. */
export const ADMIN_HEADER_LINK = 'vha-pill';

/** A solid emerald action link (the primary action in a section). */
export const ADMIN_PRIMARY_LINK = 'vha-btn vha-btn-primary';
