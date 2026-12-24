'use client';

/**
 * Account section tabs - set `aria-current="page"` on the active section.
 *
 * A tiny client component only because `usePathname` is a client hook; it decides no
 * authorisation and renders no data. The links themselves are always the same three
 * tabs for every signed-in customer.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface AccountTab {
  readonly href: string;
  readonly label: string;
}

export const ACCOUNT_TABS: readonly AccountTab[] = [
  { href: '/account', label: 'Overview' },
  { href: '/account/orders', label: 'Orders' },
  { href: '/account/details', label: 'Details' },
];

function isActive(pathname: string, href: string): boolean {
  if (href === '/account') return pathname === '/account';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AccountTabs({ tabs = ACCOUNT_TABS }: { readonly tabs?: readonly AccountTab[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Account sections" className="account-tabs">
      {tabs.map((tab) => {
        const active = isActive(pathname, tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className="focus-ring account-tab"
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
