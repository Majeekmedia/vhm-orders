'use client';

/**
 * Primary navigation for the console, on a desktop-width screen.
 *
 * ## Why this exists (client feedback, 2026-12-27)
 *
 * The console had a phone tab bar and **nothing else**. On a wide screen the tab bar is
 * hidden (`display: none` above 40rem), so the only navigation was the handful of links
 * each page happened to render: the "back" link, plus whatever that page's author added
 * to its `<nav>` row. A waiter on a laptop could reach the board and "Take an order" and
 * nothing else — no Tasks, no Console. The place that lists every destination ("Where to
 * go") is `/console`, and a shift worker is redirected from there straight back to the
 * board, so it was unreachable for exactly the people who needed a map.
 *
 * So the same list the phone tab bar uses is rendered here as a horizontal bar in the
 * header. One source (`primaryNavFor` in `lib/console-links.ts`), two presentations, so
 * desktop and phone can never disagree about what exists.
 *
 * ## Why the list is passed in
 *
 * Whether a link may be shown depends on the actor's permissions, which only the server
 * can resolve. The layout computes the list and hands it over; this component never
 * decides authorisation. A link that is not allowed is not in the list at all.
 *
 * ## Accessibility
 *
 * - `<nav aria-label="Primary">` — one landmark, shared with the phone tab bar's label.
 * - `aria-current="page"` on the active entry, with an underline and weight change so
 *   the current location is not signalled by colour alone.
 * - Touch/click targets are at least 2.25rem tall on the desktop bar.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface TopNavItem {
  readonly href: string;
  readonly label: string;
}

const CSS = `
  .console-top-nav { display: none; }
  @media (min-width: 40.01rem) {
    .console-top-nav { display: flex; }
  }
`;

/** Is `href` the page we are on (or the parent of the page we are on)? */
function isActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  // `/console/orders` stays active on `/console/orders/take`, but `/console` must not be
  // active on every page below it.
  if (href === '/console') return false;
  return pathname.startsWith(`${href}/`);
}

export function ConsoleTopNav({ items }: { items: readonly TopNavItem[] }) {
  const pathname = usePathname() ?? '';
  if (items.length === 0) return null;

  return (
    <>
      <style>{CSS}</style>
      <nav
        className="console-top-nav"
        aria-label="Primary"
        style={{
          maxWidth: 'var(--console-max-width)',
          margin: '0 auto',
          padding: '0 var(--space-6)',
          gap: 'var(--space-1)',
          flexWrap: 'wrap',
          borderTop: '1px solid rgba(255,255,255,0.12)',
        }}
      >
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className="focus-ring"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: '2.25rem',
                padding: '0 var(--space-3)',
                fontSize: 'var(--text-sm)',
                fontWeight: active ? 'var(--weight-bold)' : 'var(--weight-medium)',
                color: '#ffffff',
                textDecoration: 'none',
                opacity: active ? 1 : 0.82,
                borderBottom: active
                  ? '2px solid var(--color-gold)'
                  : '2px solid transparent',
              }}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
