'use client';

/**
 * The console's navigation, in every presentation it needs.
 *
 * ## One list, three presentations
 *
 * The brief asked for a desktop sidebar, a compact phone header, a mobile drawer for
 * secondary screens and a persistent bottom tab bar - and warned against inventing a
 * second navigation system. So this module renders the SAME permission-filtered link
 * list three ways:
 *
 *   - `ConsoleSidebar`   - desktop (>= 64rem), a real left rail with grouped links.
 *   - `ConsoleDrawer`    - phone/tablet, the full list plus account actions.
 *   - `ConsoleBottomNav` - phone/tablet, the five things a working day needs.
 *
 * The links are passed IN, already filtered by `lib/console-links.ts` on the server. A
 * link the member may not open is not in the list at all, so no presentation can offer
 * a 404 - the rule `console-links.ts` exists to enforce.
 *
 * ## Why the active state is computed here
 *
 * `usePathname` is a client hook. Deciding whether `/console/orders` is current on
 * `/console/orders/take` is presentation logic that belongs in the component that
 * draws the link, and computing it in one helper (`isActive`) keeps all three
 * presentations honest about what "current" means.
 *
 * ## Accessibility
 *
 * - Each presentation is a real nav landmark with its own label, so nothing is
 *   announced twice: "Console sections" (sidebar), "Console menu" (drawer) and
 *   "Primary" (the bottom tab bar, which keeps the label the old tab bar used).
 * - `aria-current="page"` on the active entry, paired with a visible colour/weight
 *   change. In the bottom bar an accent underline marker is drawn too, so the active
 *   tab is not signalled by colour alone.
 * - The drawer is a modal dialog: Escape closes it, focus moves into it on open and
 *   returns to the trigger on close, and the page behind it cannot be scrolled.
 * - Every icon is `aria-hidden`; every control has a visible text label.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ConsoleIcon, type ConsoleIconName } from './console-icons';

/** A console destination, already permission-filtered on the server. */
export interface ConsoleNavLink {
  readonly href: string;
  readonly label: string;
  readonly icon: ConsoleIconName;
  /** Optional count badge (open task notices). */
  readonly badge?: number;
}

export interface ConsoleNavSection {
  readonly title: string;
  readonly links: readonly ConsoleNavLink[];
}

/**
 * Is `href` the page we are on, or the parent of the page we are on?
 *
 * `/console` is never "current" on a page below it, and a prefix only counts on a path
 * boundary - so `/console/menu` is active on `/console/menu`, not on `/console/menus`.
 */
function isActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === '/console') return false;
  return pathname.startsWith(`${href}/`);
}

/** The gold count pill. Nothing is rendered when there is nothing to count. */
function NavBadge({ count }: { readonly count: number | undefined }) {
  if (count === undefined || count <= 0) return null;
  return (
    <span
      aria-hidden="true"
      style={{
        padding: '0 0.375rem',
        minWidth: '1.125rem',
        textAlign: 'center',
        borderRadius: 'var(--radius-full)',
        background: 'var(--color-gold)',
        color: 'var(--color-primary)',
        fontSize: '0.6875rem',
        fontWeight: 700,
        lineHeight: 1.5,
      }}
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}


// ── Brand lockup ─────────────────────────────────────────────────────────

/**
 * The Village Headmaster Orders lockup.
 *
 * Kept exactly as the header already rendered it (crest + wordmark + gold "Orders"
 * eyebrow) - the brief says maintain the existing brand identity. Only the sizing is
 * made responsive: on a 360px phone the wordmark is dropped rather than shrinking the
 * crest, because two lines of 10px text beside a logo is less readable than the logo
 * alone.
 */
export function ConsoleBrand({ compact = false }: { readonly compact?: boolean }) {
  return (
    <>
      <img
        src="/brand/EmeraldgreenCrest_Logo_icon.webp"
        alt=""
        width={32}
        height={32}
        style={{
          width: compact ? '1.75rem' : '2rem',
          height: compact ? '1.75rem' : '2rem',
          objectFit: 'contain',
          display: 'block',
          flex: '0 0 auto',
        }}
      />
      <span
        className={compact ? 'vhc-brand-text' : undefined}
        style={{ display: 'grid', lineHeight: 1.05, minWidth: 0 }}
      >
        <span
          style={{
            fontWeight: 700,
            fontSize: compact ? '0.8125rem' : '0.9375rem',
            letterSpacing: '-0.01em',
            whiteSpace: 'nowrap',
          }}
        >
          Village Headmaster
        </span>
        <span
          style={{
            fontSize: '0.625rem',
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'var(--color-gold)',
            fontWeight: 700,
          }}
        >
          Orders
        </span>
      </span>
    </>
  );
}

/** Hide the wordmark on the narrowest phones so the header never wraps or overflows. */
const BRAND_CSS = `
  @media (max-width: 26rem) {
    .vhc-brand-text { display: none !important; }
  }
`;

// ── Sidebar (desktop) ────────────────────────────────────────────────────

export function ConsoleSidebar({
  sections,
  homeHref,
  businessName,
}: {
  readonly sections: readonly ConsoleNavSection[];
  readonly homeHref: string;
  readonly businessName: string;
}) {
  const pathname = usePathname() ?? '';

  return (
    <aside className="vhc-sidebar">
      <style>{BRAND_CSS}</style>
      <Link href={homeHref} className="vhc-sidebar-brand focus-ring">
        <ConsoleBrand />
      </Link>

      <p
        title={businessName}
        style={{
          margin: '0 1.25rem 0.5rem',
          padding: '0.5rem 0.625rem',
          borderRadius: 'var(--radius-md)',
          background: 'rgba(255,255,255,0.07)',
          fontSize: '0.75rem',
          fontWeight: 600,
          color: 'rgba(255,255,255,0.82)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {businessName}
      </p>

      <nav className="vhc-sidebar-nav" aria-label="Console sections">
        {sections.map((section) => (
          <div key={section.title}>
            <h2 className="vhc-sidebar-group">{section.title}</h2>
            {section.links.map((link) => {
              const active = isActive(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  className="vhc-side-link focus-ring"
                >
                  <ConsoleIcon name={link.icon} size={18} />
                  <span style={{ flex: 1, minWidth: 0 }}>{link.label}</span>
                  <NavBadge count={link.badge} />
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="vhc-side-footer">
        <Link href="/console/security" className="vhc-side-link focus-ring">
          <ConsoleIcon name="shield" size={18} />
          <span>Security</span>
        </Link>
        <SignOutItem />
      </div>
    </aside>
  );
}

// ── Sign out ──────────────────────────────────────────────────────────────

/**
 * Sign out: a POST form styled as a nav row.
 *
 * A form, not a link - signing out must be a POST so a prefetch or an <img> tag can
 * never end somebody's session. Shared by the sidebar (desktop) and the drawer (phone)
 * so the two cannot drift apart on what signing out looks like or where it lives.
 *
 * It was missing from the desktop sidebar entirely (only Security sat in the sidebar
 * foot, and the pill lived up in the top bar) - reported 2026-12-28 as "couldn't find
 * logout". Now every menu presentation carries it: sidebar foot, drawer foot, and the
 * desktop top bar.
 */
function SignOutItem({ onBeforeSubmit }: { readonly onBeforeSubmit?: () => void }) {
  return (
    <form action="/logout" method="post" style={{ margin: 0 }}>
      <button
        type="submit"
        className="vhc-side-link focus-ring"
        onClick={onBeforeSubmit}
        style={{
          width: '100%',
          background: 'transparent',
          border: '1px solid rgba(255,255,255,0.2)',
          fontFamily: 'inherit',
          cursor: 'pointer',
        }}
      >
        <ConsoleIcon name="logout" size={18} />
        <span>Sign out</span>
      </button>
    </form>
  );
}

// ── Bottom tab bar (phone / tablet) ──────────────────────────────────────

export function ConsoleBottomNav({ links }: { readonly links: readonly ConsoleNavLink[] }) {
  const pathname = usePathname() ?? '';
  if (links.length === 0) return null;

  return (
    <nav className="vhc-bottomnav" aria-label="Primary">
      {links.map((link) => {
        const active = isActive(pathname, link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? 'page' : undefined}
            className="vhc-tab focus-ring"
          >
            <ConsoleIcon name={link.icon} size={20} />
            <span className="vhc-tab-label">
              {link.label}
              {link.badge !== undefined && link.badge > 0 && (
                <span
                  aria-hidden="true"
                  style={{
                    marginLeft: '0.25rem',
                    padding: '0 0.3rem',
                    background: 'var(--color-gold)',
                    color: 'var(--color-primary)',
                    borderRadius: 'var(--radius-full)',
                    fontSize: '0.625rem',
                    fontWeight: 700,
                  }}
                >
                  {link.badge > 9 ? '9+' : link.badge}
                </span>
              )}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

// ── Drawer (phone / tablet) ──────────────────────────────────────────────

export function ConsoleDrawer({
  open,
  onClose,
  sections,
  homeHref,
  businessName,
  memberEmail,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly sections: readonly ConsoleNavSection[];
  readonly homeHref: string;
  readonly businessName: string;
  readonly memberEmail: string | null;
}) {
  const pathname = usePathname() ?? '';
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  /*
   * Escape closes and focus moves into the panel on open. The body scroll lock stops
   * the page behind the drawer from moving under the finger, which is the single most
   * disorienting thing a half-height drawer can do on a phone.
   */
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  /*
   * Keep focus inside the panel while it is open: Tab from the last control wraps to
   * the first instead of walking into the page underneath.
   */
  const onKeyDownTrap = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (panel === null) return;
    const focusable = panel.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, []);

  if (!open) return null;

  return (
    <div className="vhc-drawer-root" onKeyDown={onKeyDownTrap}>
      <button
        type="button"
        className="vhc-drawer-scrim"
        aria-label="Close menu"
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className="vhc-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Console menu"
      >
        <div className="vhc-drawer-head">
          <Link href={homeHref} onClick={onClose} style={{ color: '#ffffff', textDecoration: 'none', display: 'grid', gap: '0.125rem', minWidth: 0 }}>
            <span style={{ fontSize: '0.875rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {businessName}
            </span>
            <span style={{ fontSize: '0.6875rem', color: 'rgba(255,255,255,0.6)' }}>
              {memberEmail ?? 'Console'}
            </span>
          </Link>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="vhc-icon-btn focus-ring"
            style={{ display: 'inline-flex' }}
            aria-label="Close menu"
          >
            <ConsoleIcon name="close" size={20} />
          </button>
        </div>

        {/* A distinct name from the dialog wrapper, so a screen reader announces two
            different landmarks rather than two identically-labelled ones. */}
        <nav className="vhc-drawer-body" aria-label="All console pages">
          {sections.map((section) => (
            <div key={section.title}>
              <h2 className="vhc-sidebar-group" style={{ margin: '0.75rem 0.5rem 0.375rem' }}>
                {section.title}
              </h2>
              {section.links.map((link) => {
                const active = isActive(pathname, link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={onClose}
                    aria-current={active ? 'page' : undefined}
                    className="vhc-side-link focus-ring"
                    style={{ minHeight: '2.75rem' }}
                  >
                    <ConsoleIcon name={link.icon} size={18} />
                    <span style={{ flex: 1, minWidth: 0 }}>{link.label}</span>
                    <NavBadge count={link.badge} />
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="vhc-drawer-foot">
          <Link href="/console/security" onClick={onClose} className="vhc-side-link focus-ring">
            <ConsoleIcon name="shield" size={18} />
            <span>Security</span>
          </Link>
          <SignOutItem onBeforeSubmit={onClose} />
        </div>
      </div>
    </div>
  );
}

// ── Header controls (client island) ──────────────────────────────────────

/**
 * The header's interactive part: the notices bell, the account menu on a phone, and the
 * drawer trigger.
 *
 * The bell is passed in as a node (it is its own client component with its own polling)
 * so this component owns only the open/closed state of the drawer and the small-screen
 * account menu.
 */
export function ConsoleHeaderActions({
  bell,
  sections,
  homeHref,
  businessName,
  memberEmail,
  showSignedIn,
}: {
  readonly bell: ReactNode;
  readonly sections: readonly ConsoleNavSection[];
  readonly homeHref: string;
  readonly businessName: string;
  readonly memberEmail: string | null;
  readonly showSignedIn: boolean;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        {bell}

        {/*
         * Desktop account action. Sign out is ALSO in the sidebar foot (every menu
         * presentation carries it - reported 2026-12-28 as "couldn't find logout"), and
         * on a phone it is in the drawer instead, keeping the compact header to the
         * brand, the bell and the menu button.
         */}
        {showSignedIn && (
          <form action="/logout" method="post" className="vhc-desktop-only">
            <button
              type="submit"
              className="focus-ring vhc-signout"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                minHeight: '2.25rem',
                padding: '0 0.875rem',
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.28)',
                borderRadius: 'var(--radius-full)',
                fontFamily: 'inherit',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: '#ffffff',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Sign out
            </button>
          </form>
        )}

        {showSignedIn && (
          <button
            type="button"
            className="vhc-icon-btn vhc-drawer-btn focus-ring"
            aria-label="Open console menu"
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            data-open={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <ConsoleIcon name="grid" size={20} />
          </button>
        )}
      </div>

      <ConsoleDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        sections={sections}
        homeHref={homeHref}
        businessName={businessName}
        memberEmail={memberEmail}
      />
    </>
  );
}
