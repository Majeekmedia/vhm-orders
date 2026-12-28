/**
 * Console icons - inline SVG, one consistent family (2px round strokes, 24x24 grid).
 *
 * ## Why inline SVG and not an icon package
 *
 * design.md rejects an icon font and a component-library runtime (NFR-001: the console is
 * opened on a phone on Nigerian mobile data). qrcode-generator is the only icon-adjacent
 * dependency this project has, and it draws QR codes, not UI icons.
 *
 * ## Semantics
 *
 * Every icon is decorative here: the link or button beside it always carries the visible
 * text label, so the SVG is `aria-hidden` and cannot double-announce. An icon is never
 * the only carrier of meaning.
 *
 * ## Consistency rules (ui-ux-pro-max: icon discipline)
 *
 * - One stroke width (1.8) at every size.
 * - One grid (24x24) and one line-cap style.
 * - Sizes are passed by the caller from a small set (18, 20) - never arbitrary.
 */

import type { ReactNode, SVGProps } from 'react';

export type ConsoleIconName =
  | 'grid'
  | 'orders'
  | 'take'
  | 'venues'
  | 'menu'
  | 'variants'
  | 'stock'
  | 'addons'
  | 'groups'
  | 'staff'
  | 'shifts'
  | 'checklists'
  | 'tasks'
  | 'roles'
  | 'stations'
  | 'branding'
  | 'reports'
  | 'wallet'
  | 'bell'
  | 'shield'
  | 'logout'
  | 'chevron'
  | 'calendar'
  | 'close'
  | 'sales'
  | 'plus'
  | 'help';

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  readonly name: ConsoleIconName;
  readonly size?: number;
}

/** The drawings. One entry per icon, no branching logic at render time. */
const PATHS: Record<ConsoleIconName, ReactNode> = {
  grid: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
    </>
  ),
  orders: (
    <>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h9" />
      <circle cx="2.4" cy="7" r="0.1" />
    </>
  ),
  take: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  venues: (
    <>
      <path d="M4 9.5 12 4l8 5.5" />
      <path d="M5.5 9.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5" />
      <path d="M9.5 20v-5.5h5V20" />
    </>
  ),
  menu: (
    <>
      <path d="M5 4h10.5L19 7.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
      <path d="M8 11h8M8 15h5.5" />
    </>
  ),
  variants: (
    <>
      <path d="M9 4h6v9H9z" />
      <path d="M9 8.5h6" />
      <path d="M12 13v3" />
      <path d="M6.5 16.5h11l1.5 3.5H5l1.5-3.5Z" />
    </>
  ),
  stock: (
    <>
      <path d="M3.5 8.5 12 4l8.5 4.5v7L12 20l-8.5-4.5v-7Z" />
      <path d="M3.5 8.5 12 13l8.5-4.5M12 13v7" />
    </>
  ),
  addons: (
    <>
      <path d="M12 3.5 14 8l4.5 2-4.5 2-2 4.5-2-4.5L5.5 10 10 8l2-4.5Z" />
      <path d="M18.5 16.5 19.4 18.6 21.5 19.5 19.4 20.4 18.5 22.5 17.6 20.4 15.5 19.5 17.6 18.6 18.5 16.5Z" />
    </>
  ),
  groups: (
    <>
      <circle cx="8" cy="9" r="2.5" />
      <circle cx="16" cy="9" r="2.5" />
      <path d="M3.5 19.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
      <path d="M11.5 19.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
    </>
  ),
  staff: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20c0-3.6 3.4-6 7.5-6s7.5 2.4 7.5 6" />
    </>
  ),
  shifts: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  checklists: (
    <>
      <path d="M5 6.5l2 2 3.5-3.5" />
      <path d="M13 7.5h6" />
      <path d="M5 13.5l2 2 3.5-3.5" />
      <path d="M13 14.5h6" />
      <path d="M5 19.5h14" />
    </>
  ),
  tasks: (
    <>
      <path d="M9 11.5l2.5 2.5L20 5.5" />
      <path d="M20 12.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h8.5" />
    </>
  ),
  roles: (
    <>
      <path d="M12 3.5 5 6.5v5.2c0 4 2.9 7.4 7 8.8 4.1-1.4 7-4.8 7-8.8V6.5L12 3.5Z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  stations: (
    <>
      <rect x="3.5" y="9" width="17" height="11" rx="2" />
      <path d="M3.5 13.5h17" />
      <circle cx="8" cy="16.5" r="1" />
      <circle cx="12.5" cy="16.5" r="1" />
      <path d="M8 9V6.5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2V9" />
    </>
  ),
  branding: (
    <>
      <path d="M12 3.2c4.6 0 8.3 3.4 8.3 7.6 0 2.8-2.1 4.4-4.4 4.4h-1.3a1.9 1.9 0 0 0-1.4 3.2c.5.6.2 1.6-.7 1.6-4.9 0-8.8-3.6-8.8-8.4C3.7 7 7.4 3.2 12 3.2Z" />
      <circle cx="8.4" cy="10" r="1.1" />
      <circle cx="12" cy="7.6" r="1.1" />
      <circle cx="15.6" cy="10" r="1.1" />
    </>
  ),
  reports: (
    <>
      <path d="M4.5 19.5h15" />
      <path d="M7.5 19.5v-6M12 19.5V8M16.5 19.5v-9" />
    </>
  ),
  wallet: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10h18" />
      <circle cx="16.5" cy="14.5" r="1.2" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8.5a6 6 0 1 0-12 0c0 6.5-2.5 8.5-2.5 8.5h17S18 15 18 8.5Z" />
      <path d="M13.7 20.5a2 2 0 0 1-3.4 0" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 5 6.5v5.2c0 4 2.9 7.4 7 8.8 4.1-1.4 7-4.8 7-8.8V6.5L12 3.5Z" />
    </>
  ),
  logout: (
    <>
      <path d="M14.5 8V6.5a2 2 0 0 0-2-2H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V16" />
      <path d="M10 12h10.5M17.5 8.5 21 12l-3.5 3.5" />
    </>
  ),
  chevron: (
    <>
      <path d="M9.5 6 15.5 12l-6 6" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  close: (
    <>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </>
  ),
  sales: (
    <>
      <path d="M4 17.5 9.5 11l4 3.5L20 6.5" />
      <path d="M20 6.5h-4.5M20 6.5V11" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5.5v13M5.5 12h13" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.7 9.5a2.4 2.4 0 1 1 3.2 2.3c-.6.3-.9.8-.9 1.5v.4" />
      <circle cx="12" cy="16.8" r="0.9" />
    </>
  ),
};

export function ConsoleIcon({ name, size = 20, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
