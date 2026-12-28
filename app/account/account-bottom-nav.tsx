'use client';

/**
 * Mobile bottom navigation for the customer account.
 *
 * Same pattern as the console's bottom tab bar (`app/console/console-nav.tsx`): fixed
 * to the bottom, only on small screens (`max-width: 40rem`), each tab a real link with a
 * visible label, the current section marked `aria-current="page"`, and 44px+ targets.
 * The tabs match the account header's: Overview / Orders / Details.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface AccountNavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: 'home' | 'orders' | 'details';
}

export const ACCOUNT_NAV_ITEMS: readonly AccountNavItem[] = [
  { href: '/account', label: 'Overview', icon: 'home' },
  { href: '/account/orders', label: 'Orders', icon: 'orders' },
  { href: '/account/details', label: 'Details', icon: 'details' },
];

const CSS = `
  .account-bottom-nav { display: none; }
  @media (max-width: 40rem) {
    .account-bottom-nav { display: flex; }
    .account-bottom-nav-spacer { height: 4.5rem; }
    .account-tabs { display: none !important; }
  }
`;

function isActive(pathname: string, href: string): boolean {
  if (href === '/account') return pathname === '/account';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AccountBottomNav({ items = ACCOUNT_NAV_ITEMS }: { readonly items?: readonly AccountNavItem[] }) {
  const pathname = usePathname();

  return (
    <>
      <style>{CSS}</style>
      <div aria-hidden="true" className="account-bottom-nav-spacer" />
      <nav
        className="account-bottom-nav"
        aria-label="Account"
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
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className="focus-ring"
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
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function Icon({ name }: { name: AccountNavItem['icon'] }) {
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

  if (name === 'home') {
    return (
      <svg {...common}>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
      </svg>
    );
  }
  if (name === 'orders') {
    return (
      <svg {...common}>
        <path d="M7 4h10l1 4H6l1-4Z" />
        <path d="M6 8v12h12V8" />
        <path d="M9.5 12h5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}
