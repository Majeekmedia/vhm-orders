/**
 * Permissions (FR-041, NFR-002).
 *
 * Every permission is declared here with a description, and nothing may check a
 * permission that is not in this file. That is deliberate: the role editor's
 * checkboxes and the server's `can()` call read from the same list, so they cannot
 * drift apart. A permission that exists only in the database, or only in the UI, is
 * a bug waiting to grant someone more than intended.
 *
 * Naming is `resource.verb`. A verb that means "read my own venue" is scoped with a
 * suffix (`order.read.venue`) rather than a comment, because the scope is enforced
 * by the policy layer and must be visible at the call site.
 */

export const PERMISSIONS = {
  // Business administration
  'business.manage': 'Change business details, venues, and settings',
  'business.branding.publish': 'Edit and publish the customer-facing theme',
  'venue.manage': 'Create and edit venues',
  'service_point.activate': 'Open and close tables, rooms and courts',

  // Catalogue
  'menu.read': 'View the menu',
  'menu.edit': 'Create and edit categories, items, variants and modifiers',

  // Orders
  'order.read.venue': 'View orders for assigned venues only',
  'order.read.station': 'View only the orders for the station(s) you work',
  'order.read.all': 'View orders across every venue',
  'order.accept': 'Accept a new order',
  'order.reject': 'Reject a new or accepted order',
  'order.prepare': 'Mark items as being prepared',
  'order.ready': 'Mark items as ready',
  'order.serve': 'Mark items as served',
  'order.cancel': 'Cancel an accepted or preparing order',
  'order.create.staff': 'Take an order on behalf of a guest',

  // Money
  'payment.refund': 'Issue a refund',
  'wallet.view': 'See the business wallet balance and statement',
  'payout.request': 'Request a payout to the business bank account',

  // Sessions and bookings
  'session.open': 'Open a service point for ordering',
  'session.close': 'Close a service point session',
  'booking.read': 'View court and room bookings',
  'booking.manage': 'Create and cancel bookings',

  // Staff and tasks
  'staff.manage': 'Invite, edit and deactivate staff',
  'role.manage': 'Create and edit roles and their permissions',
  'station.manage': 'Add, rename and remove preparation stations, and assign staff to them',
  'task.assign': 'Assign one-off tasks to staff',
  'task.complete': 'Complete assigned tasks and checklists',
  'checklist.manage': 'Create and edit shift checklists',

  // Stock
  'stock.read': 'View stock levels',
  'stock.adjust': 'Adjust stock levels manually',

  // Reporting and marketing
  'report.sales': 'View sales reports',
  'report.staff': 'View staff activity reports',
  'customer.read': 'View customer records',
  'discount.manage': 'Create and edit discount codes',
} as const;

export type Permission = keyof typeof PERMISSIONS;

/** Every permission, as a plain array. Used by the role editor and by tests. */
export const ALL_PERMISSIONS: readonly Permission[] = Object.keys(PERMISSIONS) as Permission[];

/**
 * The preset roles seeded for every business (FR-041).
 *
 * Presets are a starting point, not a cage: a business may clone and edit them.
 * They are defined in code rather than seeded by hand so that a new permission
 * added later cannot silently be missing from every business's roles — a test
 * asserts every preset's permissions are valid against `PERMISSIONS`.
 */
export interface PresetRole {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly Permission[];
}

export const PRESET_ROLES: readonly PresetRole[] = [
  {
    name: 'Manager',
    description: 'Runs a venue: menu, staff, tasks, service points and reports',
    permissions: [
      'business.manage', 'business.branding.publish', 'venue.manage',
      'service_point.activate', 'menu.read', 'menu.edit',
      'order.read.all', 'order.accept', 'order.reject', 'order.prepare',
      'order.ready', 'order.serve', 'order.cancel', 'order.create.staff',
      'payment.refund', 'session.open', 'session.close',
      'booking.read', 'booking.manage', 'staff.manage', 'task.assign',
      'task.complete', 'checklist.manage', 'stock.read', 'stock.adjust',
      'report.sales', 'report.staff', 'customer.read', 'discount.manage',
      'station.manage',
      // A manager may design roles, but `lib/roles.ts` limits them to granting only
      // permissions they already hold — so this does not let a manager escalate.
      'role.manage',
    ],
  },
  {
    name: 'Waiter',
    description: 'Takes and serves orders for their own venues only',
    permissions: [
      'menu.read', 'order.read.venue', 'order.accept', 'order.serve',
      'order.create.staff', 'session.open', 'session.close', 'task.complete',
    ],
  },
  {
    /*
     * Bartender (client request 2026-12-27): a bar worker makes drinks and serves them.
     * `order.read.station` is the scope, not `order.read.venue` — a bartender sees the
     * orders whose tickets route to their station(s) (the Bar station), which is what
     * D14 describes. That also makes the preset safe at a business that has several
     * venues: they never see the whole business's orders.
     *
     * No money permission, consistent with the promise that bar and kitchen staff never
     * see payments (the same rule Kitchen and Waiter follow).
     */
    name: 'Bartender',
    description: 'Makes and serves drinks for the station(s) they work',
    permissions: [
      'menu.read', 'order.read.station', 'order.accept', 'order.prepare',
      'order.ready', 'order.serve', 'stock.read', 'task.complete',
    ],
  },
  {
    name: 'Kitchen',
    description: 'Works the station queue and never sees money or customer contacts',
    permissions: [
      'menu.read', 'order.read.station', 'order.prepare', 'order.ready', 'task.complete',
    ],
  },
  {
    name: 'Cashier',
    description: 'Closes bills and takes payment; cannot edit the menu or staff',
    permissions: [
      'menu.read', 'order.read.venue', 'order.serve',
      'session.close', 'report.sales', 'task.complete',
    ],
  },
  {
    name: 'Front Desk',
    description: 'Manages rooms, bookings and arrivals',
    permissions: [
      'menu.read', 'order.read.venue', 'order.create.staff', 'booking.read',
      'booking.manage', 'service_point.activate', 'session.open', 'session.close',
      'task.complete', 'customer.read',
    ],
  },
] as const;

/**
 * The permission that must survive on at least one role in every business.
 *
 * Without this, a business can lock itself out of its own administration and the
 * only recovery is a super-admin database intervention. Enforced on save
 * (FR-041, business rule 12).
 */
export const REQUIRED_BUSINESS_PERMISSION: Permission = 'business.manage';

/** Type guard for an unvalidated string arriving from a request or the database. */
export function isPermission(value: string): value is Permission {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}

/** Filter an untrusted list down to known permissions, preserving nothing else. */
export function filterValidPermissions(values: readonly string[]): Permission[] {
  return values.filter(isPermission);
}
