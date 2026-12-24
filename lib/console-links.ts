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
}

/** Page -> the permission(s) its own guard requires. */
export const CONSOLE_LINK_REQUIREMENTS: Readonly<Record<string, LinkRequirement>> = {
  '/console': {
    // The overview needs report.sales; anyone who can work orders is redirected to the
    // board instead of seeing anything (see app/console/page.tsx).
    anyOf: ['report.sales', 'order.read.all', 'order.read.venue', 'order.read.station'],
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
  return requirement.anyOf.some((permission) => allows(actor, permission));
}
