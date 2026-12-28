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

/** One permission: a plain-language name plus a one-sentence explanation. */
export interface PermissionDefinition {
  /** Short name a business owner reads on the checkbox (no jargon). */
  readonly label: string;
  /** One sentence saying what turning this on lets a person do. */
  readonly description: string;
}

/**
 * Every permission, in words a business owner understands.
 *
 * The keys stay technical (`order.read.station`) because the policy layer checks
 * them; the **label and description** are what the role editor shows. Client feedback
 * (2026-12-27): owners found the raw keys and the old descriptions hard to follow, so
 * both are written for a non-technical reader. Labels are shown in bold, the
 * description as the explanatory line underneath.
 */
export const PERMISSIONS = {
  // Business administration
  'business.manage': {
    label: 'Business details and settings',
    description: 'Change the business name, contact details and settings.',
  },
  'business.branding.publish': {
    label: 'Customer page design',
    description: 'Edit the colours, logo, photos and wording customers see.',
  },
  'venue.manage': {
    label: 'Venues',
    description: 'Add and edit venues such as the restaurant, bar or court.',
  },
  'service_point.activate': {
    label: 'Open and close tables',
    description: 'Turn a table, room or court on or off for ordering.',
  },

  // Catalogue
  'menu.read': {
    label: 'See the menu',
    description: 'View the menu, its items and prices.',
  },
  'menu.edit': {
    label: 'Edit the menu',
    description: 'Add, edit and remove categories, dishes, prices, options and add-ons.',
  },
  /*
   * Station-scoped menu editing (client request 2026-12-28, Alex / Blessing).
   *
   * `menu.edit` stays the whole-menu grant. This is the narrower one: a staff member may
   * edit only the dishes made at the station(s) they work (Bar, Kitchen). The scope is
   * their station assignment - the same `member_stations` the owner already sets - so
   * there is one place to say "Blessing works the Bar". Categories and other stations
   * stay read-only. See `lib/station-scope.ts`.
   */
  'menu.edit.station': {
    label: 'Edit the menu for their station',
    description:
      'Add, edit, hide and delete the dishes made at the station(s) they work, such as Bar or Kitchen. Categories and other stations stay read-only.',
  },

  // Orders
  'order.read.venue': {
    label: 'See orders for their venues',
    description: 'View orders placed at the venues this person is assigned to.',
  },
  'order.read.station': {
    label: 'See orders for their station',
    description: 'View only the orders for the station(s) they work, such as Bar or Kitchen.',
  },
  'order.read.all': {
    label: 'See all orders',
    description: 'View orders from every venue in the business.',
  },
  'order.accept': {
    label: 'Accept orders',
    description: 'Accept a new order so it starts being prepared.',
  },
  'order.reject': {
    label: 'Reject orders',
    description: 'Decline a new order.',
  },
  'order.prepare': {
    label: 'Start preparing',
    description: 'Mark an accepted order as being prepared.',
  },
  'order.ready': {
    label: 'Mark ready',
    description: 'Mark an order as ready to serve.',
  },
  'order.serve': {
    label: 'Serve orders',
    description: 'Mark an order as served to the guest.',
  },
  'order.cancel': {
    label: 'Cancel orders',
    description: 'Cancel an order that has already been accepted or started.',
  },
  'order.create.staff': {
    label: 'Take orders for a guest',
    description: "Take an order at the table or counter on the guest's behalf.",
  },

  // Money
  'payment.refund': {
    label: 'Issue refunds',
    description: 'Refund a paid order.',
  },
  'wallet.view': {
    label: 'See the wallet',
    description: 'View the business wallet balance and statement.',
  },
  'payout.request': {
    label: 'Request payouts',
    description: 'Request a payout from the wallet to the business bank account.',
  },

  // Sessions and bookings
  'session.open': {
    label: 'Open a table',
    description: 'Open a table, room or court for a new guest session.',
  },
  'session.close': {
    label: 'Close a table',
    description: "Close a table's bill when the guest is finished.",
  },
  'booking.read': {
    label: 'See bookings',
    description: 'View court and room bookings.',
  },
  'booking.manage': {
    label: 'Manage bookings',
    description: 'Create and cancel court and room bookings.',
  },

  // Staff and tasks
  'staff.manage': {
    label: 'Manage staff',
    description: 'Invite staff, edit their details and disable their accounts.',
  },
  'role.manage': {
    label: 'Manage roles',
    description: 'Create roles and choose what each role is allowed to do.',
  },
  'station.manage': {
    label: 'Manage stations',
    description: 'Add or rename preparation stations (Bar, Kitchen) and assign staff to them.',
  },
  'task.assign': {
    label: 'Assign tasks',
    description: 'Give a one-off task to a staff member.',
  },
  'task.complete': {
    label: 'Complete tasks',
    description: 'Tick off assigned tasks and daily checklists.',
  },
  'checklist.manage': {
    label: 'Manage checklists',
    description: 'Create and edit daily or one-off staff checklists.',
  },

  // Stock
  'stock.read': {
    label: 'See stock levels',
    description: 'View how much of each tracked item is left.',
  },
  'stock.adjust': {
    label: 'Adjust stock',
    description: 'Add or remove stock (deliveries, wastage) and turn stock tracking on or off.',
  },

  // Reporting and marketing
  'report.sales': {
    label: 'See sales reports',
    description: 'View sales, commission and top-selling items.',
  },
  'report.staff': {
    label: 'See staff reports',
    description: 'View what staff have accepted, prepared and served.',
  },
  'customer.read': {
    label: 'See customer records',
    description: 'View customer names and phone numbers.',
  },
  'discount.manage': {
    label: 'Manage discount codes',
    description: 'Create and edit discount codes.',
  },
} as const satisfies Record<string, PermissionDefinition>;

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

/**
 * The plain-language name for a permission.
 *
 * Unknown strings fall back to themselves rather than throwing: a stale permission
 * left in a role row must still render something in the editor instead of a blank.
 */
export function permissionLabel(permission: string): string {
  return isPermission(permission) ? PERMISSIONS[permission].label : permission;
}

/** The one-sentence explanation shown under a permission's label. */
export function permissionDescription(permission: string): string {
  return isPermission(permission) ? PERMISSIONS[permission].description : '';
}
