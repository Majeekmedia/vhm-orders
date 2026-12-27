'use client';

/**
 * Mobile bottom navigation for the console.
 *
 * Staff work the board on a phone, and a top header with a handful of text links is
 * awkward to reach one-handed. This is the standard bottom tab bar: fixed to the
 * bottom, only on small screens (`max-width: 40rem`), with the current page
 * highlighted by `aria-current="page"`.
 *
 * ## Why the links are passed in
 *
 * Which links are allowed depends on the member's permissions, which are resolved on
 * the server. The layout computes the allowed set with `canOpenConsolePage` and hands
 * the resulting list here - this component never decides authorisation. A link that is
 * not allowed is not in the list, so the navbar cannot offer a 404 either.
 *
 * ## Accessibility
 *
 * - `<nav aria-label="Primary">` landmark.
 * - Each tab is a real link with a visible label (not an icon alone).
 * - `aria-current="page"` marks the active one.
 * - Touch targets are 3.25rem tall, above the 44px minimum.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface BottomNavItem {
  readonly href: string;
  readonly label: string;
  /** Optional count badge, e.g. open task notices on the Tasks tab. */
  readonly badge?: number;
}

/**
 * The icon for a primary-nav href.
 *
 * Decided HERE, inside the client component, not by the server layout that builds the
 * item list. In a `'use client'` module every export is a client reference, so a server
 * component that *calls* one (rather than rendering it) gets
 * "Attempted to call bottomNavIcon() from the server but bottomNavIcon is on the client"
 * and the whole /console tree 500s. Keeping the mapping private means the server only
 * ever hands over data (href, label, badge).
 */
function iconFor(href: string): 'orders' | 'take' | 'tasks' | 'console' | 'menu' | 'venues' {
  if (href === '/console/orders') return 'orders';
  if (href === '/console/orders/take') return 'take';
  if (href === '/console/tasks') return 'tasks';
  if (href === '/console/menu') return 'menu';
  if (href === '/console/venues') return 'venues';
  return 'console';
}

const CSS = `
  .console-bottom-nav { display: none; }
  @media (max-width: 40rem) {
    .console-bottom-nav { display: flex; }
    .console-bottom-nav-spacer { height: 4.5rem; }
  }
`;

export function ConsoleBottomNav({ items }: { items: readonly BottomNavItem[] }) {
  const pathname = usePathname();
  if (items.length === 0) return null;

  return (
    <>
      <style>{CSS}</style>
      <div aria-hidden="true" className="console-bottom-nav-spacer" />
      <nav
        className="console-bottom-nav"
        aria-label="Primary"
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 60,
          background: 'var(--color-surface)',
          borderTop: '1px solid var(--color-border)',
          boxShadow: '0 -4px 16px rgba(14, 25, 37, 0.08)',
          paddingBottom: 'env(safe-area-inset-bottom, 0)',
        }}
      >
        {items.map((item) => {
          const active =
            pathname === item.href ||
            (item.href !== '/console' && pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              style={{
                flex: 1,
                display: 'grid',
                placeItems: 'center',
                gap: '0.125rem',
                minHeight: '3.25rem',
                padding: '0.4375rem 0.25rem',
                textDecoration: 'none',
                color: active ? 'var(--color-accent)' : 'var(--color-text-muted)',
                fontSize: '0.6875rem',
                fontWeight: active ? 'var(--weight-bold)' : 'var(--weight-medium)',
                letterSpacing: '0.01em',
              }}
            >
              <Icon name={iconFor(item.href)} />
              <span>
                {item.label}
                {item.badge !== undefined && item.badge > 0 && (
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
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function Icon({ name }: { name: ReturnType<typeof iconFor> }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  if (name === 'orders') {
    return (
      <svg {...common}>
        <path d="M4 6h16M4 12h16M4 18h10" />
      </svg>
    );
  }
  if (name === 'take') {
    return (
      <svg {...common}>
        <path d="M12 5v14M5 12h14" />
      </svg>
    );
  }
  if (name === 'tasks') {
    return (
      <svg {...common}>
        <path d="M9 11l3 3 8-8" />
        <path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />
      </svg>
    );
  }
  if (name === 'menu') {
    return (
      <svg {...common}>
        <path d="M5 4h11l3 3v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
        <path d="M8 11h8M8 15h6" />
      </svg>
    );
  }
  if (name === 'venues') {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="7" height="7" rx="1.5" />
        <rect x="14" y="4" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}
