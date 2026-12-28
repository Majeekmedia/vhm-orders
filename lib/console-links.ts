/**
 * Which console pages a member may open.
 *
 * ## Why this exists
 *
 * The console nav on a page used to link to every screen unconditionally. A waiter
 * clicked "Venues and QR codes", landed on the venues page, and got a 404 - because
 * that page is guarded by `venue.manage`, which a waiter does not hold. A 404 from a
 * link the platform itself showed reads as a broken product.
 *
 * The rule: **a link is only rendered when the target page's guard would pass.** The
 * requirement map below mirrors each page's own `allows(...)` check, so a link and its
 * page cannot disagree.
 *
 * Keep this in step when a page's guard changes: the entry is the source of truth for
 * nav visibility and the page remains the authority for access.
 */

import { allows, type Actor } from './policy';
import type { Permission } from './permissions';

interface LinkRequirement {
  /** Any ONE of these permissions opens the page. */
  readonly anyOf: readonly Permission[];
  /**
   * Open to every member of the business, no permission needed.
   *
   * Used for `/console/security` and `/console/mfa/challenge` (a person's own login
   * and second-factor challenge — nothing to do with their role).
   */
  readonly member?: boolean;
}

/** Page -> the permission(s) its own guard requires. */
export const CONSOLE_LINK_REQUIREMENTS: Readonly<Record<string, LinkRequirement>> = {
  '/console': {
    /*
     * Openable by every member. The page itself renders one of three real things:
     * the dashboard (report.sales), a redirect to the orders board (a shift worker),
     * or an explanation naming the role when it grants no page at all.
     *
     * It used to require one of the four view permissions, so a waiter was shown
     * "Back to console" on the board although the link just bounced them back to the
     * board they were already on - the dead link reported 2026-12-27.
     */
    anyOf: [],
    member: true,
  },
  '/console/orders': {
    anyOf: ['order.read.all', 'order.read.venue', 'order.read.station'],
  },
  '/console/orders/take': { anyOf: ['order.create.staff'] },
  '/console/venues': { anyOf: ['venue.manage'] },
  '/console/venues/print': { anyOf: ['venue.manage'] },
  // A station-scoped menu editor opens the Menu page too — it shows only their items.
  '/console/menu': { anyOf: ['menu.edit', 'menu.edit.station'] },
  '/console/variants': { anyOf: ['menu.edit'] },
  '/console/venue-menu': { anyOf: ['menu.edit'] },
  '/console/addons': { anyOf: ['menu.edit'] },
  '/console/extras': { anyOf: ['stock.adjust', 'menu.edit'] },
  '/console/stock': { anyOf: ['stock.adjust'] },
  '/console/staff': { anyOf: ['staff.manage', 'role.manage'] },
  '/console/roles': { anyOf: ['role.manage'] },
  '/console/stations': { anyOf: ['station.manage'] },
  '/console/shifts': { anyOf: ['staff.manage'] },
  '/console/checklists': { anyOf: ['checklist.manage'] },
  '/console/tasks': { anyOf: ['task.complete', 'task.assign'] },
  '/console/wallet': { anyOf: ['wallet.view', 'payout.request'] },
  '/console/branding': { anyOf: ['business.branding.publish'] },
  '/console/reports': { anyOf: ['report.sales'] },
  /*
   * Own-account security (two-factor). Open to every member: it is their own login,
   * so a waiter must be able to switch it on or off without asking the owner.
   */
  '/console/security': { anyOf: [], member: true },
  /*
   * The second-factor challenge itself. Every member can need it, and it is never
   * linked from nav (it is reached by redirect while MFA is pending).
   */
  '/console/mfa/challenge': { anyOf: [], member: true },
};

/**
 * May this actor open the console page at `href`?
 *
 * An href with no requirement entry is treated as NOT visible - fail closed. A page
 * added later without registering its permission here must not silently appear in nav
 * for someone who would then get a 404.
 */
export function canOpenConsolePage(actor: Actor, href: string): boolean {
  const requirement = CONSOLE_LINK_REQUIREMENTS[href];
  if (requirement === undefined) return false;
  // `member: true` means any business member may open it.
  if (requirement.member === true) return true;
  return requirement.anyOf.some((permission) => allows(actor, permission));
}

/**
 * Where this member's "home" link should point.
 *
 * A "← Back to console" link on every console page used to work only for people who
 * could see the overview (`report.sales`). A waiter has no `report.sales`, so `/console`
 * redirects them straight back to `/console/orders` — the page they were already on.
 * The link appeared to do nothing (reported 2026-12-27).
 *
 * The overview is the home only for people who can see a dashboard. A shift worker's
 * home is the orders board (or tasks), which is the first page they may open.
 *
 * Returns null when the member can open none of them, so a back-link can be omitted
 * rather than rendered as a dead end.
 */
export function consoleHomeHref(actor: Actor): string | null {
  // The dashboard, for people who can see one.
  if (allows(actor, 'report.sales')) return '/console';
  // A shift worker's home is the board (the console overview would redirect there).
  if (canOpenConsolePage(actor, '/console/orders')) return '/console/orders';
  if (canOpenConsolePage(actor, '/console/tasks')) return '/console/tasks';
  // No page of their own: /console explains which role and how to fix it.
  return '/console';
}

/** The label matching `consoleHomeHref` - "Back to console" only when it is the overview. */
export function consoleHomeLabel(actor: Actor): string {
  const href = consoleHomeHref(actor);
  if (href === '/console/orders') return 'Back to the board';
  if (href === '/console/tasks') return 'Back to tasks';
  return 'Back to console';
}

// ── Navigating between pages ──────────────────────────────────────────────

/**
 * The human name of every console page, used wherever the page is linked to.
 *
 * ## Why a name map and not the page's own `<h1>`
 *
 * Most links between console pages are generated (the quick-link strip, the "go to the
 * Menu" empty state, the settings pointer under the add-ons tab), and none of those
 * render the target page's heading — they are written on a different screen at a
 * different time. Without one map, a link says "Extras" on one page and "Add-ons
 * availability" on the next.
 *
 * ## Why this is separate from `CONSOLE_LINK_REQUIREMENTS`
 *
 * The requirement entry answers "may this person open it?". The label answers "what do
 * we call it?". A page can be registered and unnamed (it is then simply never offered
 * as a link — see `relatedLinksFor`), but it cannot be labelled and unregistered, which
 * a test asserts.
 */
export const CONSOLE_PAGE_LABELS: Readonly<Record<string, string>> = {
  '/console': 'Console overview',
  '/console/orders': 'Orders board',
  '/console/orders/take': 'Take an order',
  '/console/menu': 'Menu',
  '/console/variants': 'Variants',
  '/console/addons': 'Add-on groups',
  '/console/extras': 'Add-ons availability',
  '/console/stock': 'Stock',
  '/console/venue-menu': 'Venue availability and pricing',
  '/console/venues': 'Venues and QR codes',
  '/console/venues/print': 'Print QR codes',
  '/console/staff': 'Staff',
  '/console/roles': 'Roles and permissions',
  '/console/stations': 'Stations',
  '/console/shifts': 'Shifts',
  '/console/checklists': 'Checklists',
  '/console/tasks': 'Tasks',
  '/console/reports': 'Reports',
  '/console/wallet': 'Wallet',
  '/console/branding': 'Branding',
  '/console/security': 'Security',
  '/console/mfa/challenge': 'Two-factor verification',
};

/**
 * Pages a person is likely to need next, from each page.
 *
 * ## Why this exists (client feedback, 2026-12-27)
 *
 * The Add-ons tab on an item said "Edit the options themselves on the Extras page" — and
 * there was no link to it. The owner was on the Menu page, was told about another page,
 * and had to find it himself in a console he does not know. That is the same complaint
 * as the menu work: the platform should not name a place without taking you there.
 *
 * So every page now lists its neighbours, and the list is **filtered by the same
 * permission check the pages themselves use**. A link is never rendered to a page the
 * member would 404 on — the rule this whole module exists to enforce.
 *
 * The lists are deliberately short (3-5) and ordered by what the work usually needs
 * next, not alphabetically. A "related links" block that lists everything is the
 * overview page, which already exists.
 */
export const CONSOLE_RELATED: Readonly<Record<string, readonly string[]>> = {
  '/console/orders': ['/console/orders/take', '/console/venues', '/console/tasks'],
  '/console/orders/take': ['/console/orders', '/console/menu', '/console/venues'],
  '/console/menu': ['/console/variants', '/console/addons', '/console/extras', '/console/venue-menu', '/console/stock'],
  '/console/variants': ['/console/menu', '/console/addons', '/console/venue-menu'],
  '/console/addons': ['/console/extras', '/console/menu', '/console/variants'],
  '/console/extras': ['/console/addons', '/console/menu', '/console/stock'],
  '/console/stock': ['/console/menu', '/console/extras'],
  '/console/venue-menu': ['/console/menu', '/console/venues'],
  '/console/venues': ['/console/venue-menu', '/console/menu', '/console/orders'],
  '/console/venues/print': ['/console/venues', '/console/menu'],
  '/console/staff': ['/console/roles', '/console/stations', '/console/shifts', '/console/checklists'],
  '/console/roles': ['/console/staff', '/console/stations'],
  '/console/stations': ['/console/staff', '/console/roles', '/console/orders'],
  '/console/shifts': ['/console/staff', '/console/stations'],
  '/console/checklists': ['/console/tasks', '/console/staff'],
  '/console/tasks': ['/console/checklists', '/console/orders'],
  '/console/reports': ['/console/orders', '/console/wallet', '/console/menu'],
  '/console/wallet': ['/console/reports'],
  '/console/branding': ['/console/menu', '/console/venues'],
  '/console/security': ['/console'],
};

/** A link to another console page: an href and the words the user reads. */
export interface ConsoleQuickLink {
  readonly href: string;
  readonly label: string;
}

/**
 * The quick links for `current`, for this actor.
 *
 * Returns an empty list for a page with no entry, for the page itself, and for every
 * target this actor may not open. That last rule is the one that matters: a link the
 * member would 404 on is worse than no link, because it teaches them the platform is
 * broken. An unlabelled target is dropped too rather than rendered as a raw path.
 */
export function relatedLinksFor(actor: Actor, current: string): readonly ConsoleQuickLink[] {
  const targets = CONSOLE_RELATED[current] ?? [];
  const links: ConsoleQuickLink[] = [];

  for (const rawHref of targets) {
    /*
     * `/console` is "back to the dashboard" only for someone who gets a dashboard. For a
     * shift worker it redirects straight to the board, so a link labelled "Console
     * overview" would be a link that goes somewhere else. Substitute the member's real
     * home instead.
     */
    const href =
      rawHref === '/console' && !consoleShowsOverview(actor)
        ? (consoleHomeHref(actor) ?? rawHref)
        : rawHref;

    if (href === current) continue;
    if (!canOpenConsolePage(actor, href)) continue;
    const label = CONSOLE_PAGE_LABELS[href];
    if (label === undefined) continue;
    links.push({ href, label });
  }

  return links;
}

/**
 * Does `/console` render the dashboard for this actor?
 *
 * `/console` is open to every member, but for anyone without `report.sales` it is a
 * signpost that redirects to the board (or tasks). So "can open `/console`" is NOT the
 * same question as "does `/console` show me anything". Nav uses this: a "Console" tab
 * that bounces a waiter back to the board they are already on is a dead tab.
 */
export function consoleShowsOverview(actor: Actor): boolean {
  return allows(actor, 'report.sales');
}

/**
 * The primary navigation: the few pages a member reaches for all day.
 *
 * One list, used by both the desktop top bar and the phone tab bar, so the two can
 * never disagree about what exists or what it is called. Order is the order of a
 * working day: the queue first, then the jobs around it, then the overview last.
 */
export const CONSOLE_PRIMARY_NAV: readonly string[] = [
  '/console/orders',
  '/console/orders/take',
  '/console/tasks',
  '/console/menu',
  '/console/venues',
  '/console',
];

/**
 * Is this page a destination for `actor` in the primary navigation?
 *
 * `/console` is open to every member but only *shows* something to a member who can
 * see the dashboard: anyone else is redirected to the board. So the overview entry is
 * filled in only when it would not immediately bounce the member back to a page they
 * are already on — the same rule `consoleHomeHref` follows. A tab that goes nowhere is
 * worse than one fewer tab.
 */
function primaryNavTarget(actor: Actor, href: string): boolean {
  if (href === '/console') return consoleShowsOverview(actor);
  return canOpenConsolePage(actor, href);
}

/** The primary navigation for this actor, permission-filtered and ordered. */
export function primaryNavFor(actor: Actor): readonly ConsoleQuickLink[] {
  const links: ConsoleQuickLink[] = [];

  for (const href of CONSOLE_PRIMARY_NAV) {
    if (!primaryNavTarget(actor, href)) continue;
    const label = CONSOLE_PAGE_LABELS[href];
    if (label === undefined) continue;
    links.push({ href, label });
  }

  return links;
}

/** How many tabs the phone bar can carry at 360px before the labels stop fitting. */
export const CONSOLE_BOTTOM_NAV_MAX = 5;

/**
 * Which primary pages become phone tabs, for this actor.
 *
 * ## Why this is a rule and not a hand-written list
 *
 * The first draft of the redesigned shell carried its own hardcoded tab list, and
 * "Take an order" silently vanished from every phone - a waiter's whole day is Orders,
 * Take and Tasks. So the tabs are derived from `primaryNavFor` (the same
 * permission-filtered list the desktop uses) and only trimmed when it does not fit.
 *
 * An owner has six primary screens; a phone bar fits five. When it overflows,
 * `/console/orders/take` gives up its slot first: it is an action ON the board rather
 * than a destination in its own right, and the desktop bar is where it belongs. A
 * shift worker never overflows, so they keep Take. Everything left out of the bar is
 * in the drawer, which lists every page the member may open.
 */
export function bottomNavHrefsFor(actor: Actor): readonly string[] {
  const primary = primaryNavFor(actor).map((link) => link.href);
  const trimmed =
    primary.length > CONSOLE_BOTTOM_NAV_MAX
      ? primary.filter((href) => href !== '/console/orders/take')
      : primary;
  return trimmed.slice(0, CONSOLE_BOTTOM_NAV_MAX);
}

/**
 * The short label for a primary-nav tab.
 *
 * The phone tab bar gives each tab about a sixth of a 360px screen, so "Venues and QR
 * codes" would wrap and push the icon out of the bar. The long name stays on the page
 * and in links; the tab gets one word.
 *
 * A tab with no short label falls back to the full name rather than being hidden - a
 * missing nav entry is worse than a cramped one.
 */
const CONSOLE_NAV_SHORT: Readonly<Record<string, string>> = {
  '/console/orders': 'Orders',
  '/console/orders/take': 'Take',
  '/console/tasks': 'Tasks',
  '/console/menu': 'Menu',
  '/console/venues': 'Venues',
  '/console': 'Console',
};

export function navShortLabel(href: string): string {
  return CONSOLE_NAV_SHORT[href] ?? CONSOLE_PAGE_LABELS[href] ?? href;
}
