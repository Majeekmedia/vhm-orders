/**
 * Presentation metadata for the console's destinations: icon, one-line description, and
 * which group a screen belongs to.
 *
 * ## Why this is separate from `console-links.ts`
 *
 * `console-links.ts` answers two questions that are SECURITY questions - "may this member
 * open this page?" and "what is it called?" - and the tests there hold it to that. This
 * module answers a third, purely visual question: "how is it drawn in the nav and on the
 * dashboard?". Keeping them apart means a redesign can change a description or an icon
 * without touching the file that decides access.
 *
 * The icons are names, not components, so this module stays importable from a server
 * component; `app/console/console-icons.tsx` maps a name to its drawing.
 *
 * ## The grouping rule
 *
 * A restaurant's day runs: take the order, make it, stock it, staff it, get paid. So the
 * groups are ORDER of use, not alphabetical, and the everyday screens (Orders, Menu,
 * Venues, Stock) sit in the first two groups rather than being buried among settings.
 *
 * A group is never empty for the member: the nav only renders a group heading when at
 * least one of its links survived the permission filter.
 */

import type { ConsoleIconName } from '../app/console/console-icons';

export interface ConsolePageMeta {
  /** Icon drawn beside the label. */
  readonly icon: ConsoleIconName;
  /** One sentence: what this screen is for. Shown on cards, never on the sidebar. */
  readonly description: string;
}

/**
 * Every console page's icon and description.
 *
 * Mirrors `CONSOLE_PAGE_LABELS` in `console-links.ts` key for key - a test asserts it,
 * because a page missing here would render a card with a default icon and no sentence.
 */
export const CONSOLE_PAGE_META: Readonly<Record<string, ConsolePageMeta>> = {
  '/console': {
    icon: 'grid',
    description: 'Your business at a glance.',
  },
  '/console/orders': {
    icon: 'orders',
    description: 'Live orders from guests, and the buttons to move them along.',
  },
  '/console/orders/take': {
    icon: 'take',
    description: 'Put an order in for a table, room or court yourself.',
  },
  '/console/venues': {
    icon: 'venues',
    description: 'Tables, rooms and courts, each with its own QR code.',
  },
  '/console/menu': {
    icon: 'menu',
    description: 'Categories, items, variants and modifiers.',
  },
  '/console/variants': {
    icon: 'variants',
    description: 'Sizes and portions such as Full / Half, with their price difference.',
  },
  '/console/venue-menu': {
    icon: 'venues',
    description: 'Offer a dish at some venues and not others, or give it a venue-only price.',
  },
  '/console/stock': {
    icon: 'stock',
    description: 'Levels, adjustments and the full audit history.',
  },
  '/console/extras': {
    icon: 'addons',
    description: 'Turn extras like extra beef or salad on and off as stock runs out.',
  },
  '/console/addons': {
    icon: 'groups',
    description: 'Build a list of extras and choose which dishes offer them.',
  },
  '/console/staff': {
    icon: 'staff',
    description: 'Invite staff and see who is in the business.',
  },
  '/console/shifts': {
    icon: 'shifts',
    description: 'Who is on duty at each venue, and when.',
  },
  '/console/checklists': {
    icon: 'checklists',
    description: 'Daily and one-off checklists scoped to a venue.',
  },
  '/console/tasks': {
    icon: 'tasks',
    description: "Today's checklists and any one-off tasks assigned to you.",
  },
  '/console/roles': {
    icon: 'roles',
    description: 'Create your own roles and choose exactly what each may do.',
  },
  '/console/stations': {
    icon: 'stations',
    description: "Bar, Kitchen and more - assign staff so each sees only their station's orders.",
  },
  '/console/branding': {
    icon: 'branding',
    description: 'Logo, colours and tagline shown to customers.',
  },
  '/console/reports': {
    icon: 'reports',
    description: 'Sales, commission, top items and staff activity by venue and date.',
  },
  '/console/wallet': {
    icon: 'wallet',
    description: 'Balance, statement and payout requests.',
  },
  '/console/security': {
    icon: 'shield',
    description: 'Your own sign-in and two-factor settings.',
  },
  '/console/mfa/challenge': {
    icon: 'shield',
    description: 'Enter your authenticator code.',
  },
  '/console/venues/print': {
    icon: 'venues',
    description: 'Print the venue QR sheets.',
  },
};

/** A named group of console pages, in the order the nav draws them. */
export interface ConsoleNavGroup {
  readonly title: string;
  readonly hrefs: readonly string[];
}

/**
 * How the sidebar is grouped.
 *
 * Every registered console page appears exactly once, except the second-factor challenge
 * (which is reached by redirect, never by a link) and the QR print sheet (a sub-page of
 * Venues, reachable from Venues). A test asserts that every linkable page is grouped, so
 * a new screen cannot be added and then be invisible in the sidebar.
 */
export const CONSOLE_NAV_GROUPS: readonly ConsoleNavGroup[] = [
  {
    title: 'Today',
    hrefs: ['/console/orders', '/console/orders/take', '/console/tasks'],
  },
  {
    title: 'Catalogue',
    hrefs: [
      '/console/menu',
      '/console/venues',
      '/console/venue-menu',
      '/console/variants',
      '/console/addons',
      '/console/extras',
      '/console/stock',
    ],
  },
  {
    title: 'Team',
    hrefs: [
      '/console/staff',
      '/console/shifts',
      '/console/stations',
      '/console/checklists',
      '/console/roles',
    ],
  },
  {
    title: 'Business',
    hrefs: ['/console/reports', '/console/wallet', '/console/branding'],
  },
];

/** Pages that are navigated to by redirect or from a parent page, never from a link. */
export const CONSOLE_UNLINKED_PAGES: readonly string[] = [
  '/console/mfa/challenge',
  '/console/venues/print',
];

/**
 * Pages that are real destinations in the sidebar but deliberately NOT dashboard cards.
 *
 *   - `/console` and `/console/security` are the brand link and the sidebar foot; a card
 *     for either would be a card for where you already are.
 *   - `/console/orders/take` is an ACTION on the orders board (the "Take an order"
 *     button), not a module in its own right. A card for it would sit beside "Orders"
 *     and compete with it, which is the opposite of the hierarchy the redesign wanted.
 *     It stays in the sidebar's "Today" group, where it belongs.
 *
 * Listed explicitly rather than left to drift: anyone who adds a page must decide, and
 * this list is where that decision is recorded.
 */
export const CONSOLE_OVERVIEW_EXCLUDED: readonly string[] = [
  '/console',
  '/console/security',
  '/console/orders/take',
];

/** The dashboard's ordering: the screens an owner opens most, first. */
export const CONSOLE_OVERVIEW_ORDER: readonly string[] = [
  '/console/orders',
  '/console/venues',
  '/console/menu',
  '/console/variants',
  '/console/venue-menu',
  '/console/stock',
  '/console/extras',
  '/console/addons',
  '/console/staff',
  '/console/shifts',
  '/console/checklists',
  '/console/tasks',
  '/console/roles',
  '/console/stations',
  '/console/branding',
  '/console/reports',
  '/console/wallet',
];

/** The icon and description for a console page, with a safe default. */
export function consolePageMeta(href: string): ConsolePageMeta {
  return CONSOLE_PAGE_META[href] ?? { icon: 'grid', description: '' };
}
