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
  '/console/menu': { anyOf: ['menu.edit'] },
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
