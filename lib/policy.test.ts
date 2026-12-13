import { describe, expect, it } from 'vitest';
import { buildActor, can, wouldOrphanBusiness, type Actor } from './policy';
import { ALL_PERMISSIONS, isPermission, type Permission } from './permissions';

const BUSINESS_A = 'aaaaaaaa-0000-0000-0000-000000000001';
const BUSINESS_B = 'bbbbbbbb-0000-0000-0000-000000000002';
const VENUE_BAR = '11111111-0000-0000-0000-000000000001';
const VENUE_RESTAURANT = '22222222-0000-0000-0000-000000000002';

function actor(overrides: Partial<{
  permissions: readonly string[];
  venueIds: readonly string[];
  isOwner: boolean;
  isPlatformAdmin: boolean;
  businessId: string;
}> = {}): Actor {
  return buildActor(
    {
      userId: 'user-1',
      businessId: overrides.businessId ?? BUSINESS_A,
      roleId: 'role-1',
      permissions: overrides.permissions ?? [],
      venueIds: overrides.venueIds ?? [],
      isOwner: overrides.isOwner ?? false,
      isPlatformAdmin: overrides.isPlatformAdmin ?? false,
    },
    isPermission,
  );
}

describe('can — tenant isolation', () => {
  it('allows a permitted action on the actor’s own business', () => {
    const manager = actor({ permissions: ['order.accept'] });
    expect(can(manager, 'order.accept', { businessId: BUSINESS_A })).toBe('allow');
  });

  it('returns not_found — never forbidden — for another tenant’s record', () => {
    // 403 would confirm the record exists. 404 does not. This is AC-002.
    const manager = actor({ permissions: ['order.accept'] });
    expect(can(manager, 'order.accept', { businessId: BUSINESS_B })).toBe('not_found');
  });

  it('refuses another tenant even when the actor holds the permission', () => {
    const owner = actor({
      permissions: ['order.read.all', 'business.manage'],
      isOwner: true,
    });
    expect(can(owner, 'order.read.all', { businessId: BUSINESS_B })).toBe('not_found');
  });

  it('does not leak existence across tenants for a permission the actor lacks', () => {
    // The tenant check runs FIRST. A user with no permission at all asking about
    // another tenant's record must get 404, not 403 — otherwise the difference
    // between the two responses reveals that the record exists.
    const nobody = actor({ permissions: [] });
    expect(can(nobody, 'order.accept', { businessId: BUSINESS_B })).toBe('not_found');
  });

  it('treats a record with no businessId as unscoped rather than erroring', () => {
    const manager = actor({ permissions: ['menu.read'] });
    expect(can(manager, 'menu.read', {})).toBe('allow');
  });
});

describe('can — permission check', () => {
  it('forbids a permission the role does not hold', () => {
    const waiter = actor({ permissions: ['order.serve'] });
    expect(can(waiter, 'payment.refund')).toBe('forbidden');
  });

  it('allows when the permission is held', () => {
    const manager = actor({ permissions: ['payment.refund'] });
    expect(can(manager, 'payment.refund')).toBe('allow');
  });
});

describe('can — venue scope', () => {
  it('allows a bar-scoped waiter to act on a bar order', () => {
    const waiter = actor({ permissions: ['order.accept'], venueIds: [VENUE_BAR] });
    expect(
      can(waiter, 'order.accept', { businessId: BUSINESS_A, venueId: VENUE_BAR }),
    ).toBe('allow');
  });

  it('forbids a bar-scoped waiter from acting on a restaurant order', () => {
    // FR-042: a venue-scoped role must not reach another venue by URL.
    const waiter = actor({ permissions: ['order.accept'], venueIds: [VENUE_BAR] });
    expect(
      can(waiter, 'order.accept', { businessId: BUSINESS_A, venueId: VENUE_RESTAURANT }),
    ).toBe('forbidden');
  });

  it('lets an owner bypass venue scope by default', () => {
    const owner = actor({ permissions: ['order.read.all'], venueIds: [], isOwner: true });
    expect(
      can(owner, 'order.read.all', { businessId: BUSINESS_A, venueId: VENUE_RESTAURANT }),
    ).toBe('allow');
  });

  it('can refuse the owner bypass when a caller explicitly disables it', () => {
    const owner = actor({ permissions: ['order.read.all'], venueIds: [], isOwner: true });
    expect(
      can(owner, 'order.read.all', { businessId: BUSINESS_A, venueId: VENUE_RESTAURANT }, {
        ownerBypassesScope: false,
      }),
    ).toBe('forbidden');
  });

  it('does not bypass scope for a non-owner with no venues assigned', () => {
    const staff = actor({ permissions: ['order.accept'], venueIds: [], isOwner: false });
    expect(
      can(staff, 'order.accept', { businessId: BUSINESS_A, venueId: VENUE_BAR }),
    ).toBe('forbidden');
  });

  it('applies no scope check when the resource has no venue', () => {
    const manager = actor({ permissions: ['menu.edit'], venueIds: [] });
    expect(can(manager, 'menu.edit', { businessId: BUSINESS_A })).toBe('allow');
  });
});

describe('can — platform admin', () => {
  it('allows a platform admin any action', () => {
    const admin = actor({ isPlatformAdmin: true });
    expect(can(admin, 'payout.request')).toBe('allow');
  });

  it('is documented as not placing orders as a business, which this layer cannot express', () => {
    // Honest limitation: `can()` cannot distinguish "admin acting on the platform"
    // from "admin impersonating a business". That rule is enforced at the route
    // level by refusing business-scoped mutations from the platform console.
    // Recorded as a test so the gap is visible rather than forgotten.
    const admin = actor({ isPlatformAdmin: true });
    expect(can(admin, 'order.create.staff')).toBe('allow');
  });
});

describe('wouldOrphanBusiness', () => {
  it('is false when the proposed role keeps business.manage', () => {
    expect(wouldOrphanBusiness(['business.manage', 'menu.read'], [])).toBe(false);
  });

  it('is false when another role holds business.manage', () => {
    expect(wouldOrphanBusiness(['menu.read'], [['business.manage']])).toBe(false);
  });

  it('is true when no role would hold business.manage', () => {
    // Business rule 12: the platform must refuse to leave a business unmanageable.
    expect(wouldOrphanBusiness(['menu.read'], [['order.accept']])).toBe(true);
  });

  it('is true with no other roles and no admin permission', () => {
    expect(wouldOrphanBusiness([], [])).toBe(true);
  });
});

describe('buildActor', () => {
  it('drops unknown permissions rather than trusting the database blindly', () => {
    const built = buildActor(
      {
        userId: 'u', businessId: BUSINESS_A, roleId: 'r',
        permissions: ['order.accept', 'made.up'],
        venueIds: [], isOwner: false, isPlatformAdmin: false,
      },
      isPermission,
    );
    expect(built.permissions.has('order.accept')).toBe(true);
    expect(built.permissions.size).toBe(1);
  });

  it('produces a Set so membership checks are cheap', () => {
    const built = buildActor(
      {
        userId: 'u', businessId: BUSINESS_A, roleId: 'r',
        permissions: ['menu.read'] as Permission[], venueIds: [VENUE_BAR],
        isOwner: false, isPlatformAdmin: false,
      },
      isPermission,
    );
    expect(built.permissions).toBeInstanceOf(Set);
    expect(built.venueIds).toBeInstanceOf(Set);
  });

  /*
   * The owner rule exists because the alternative locks people out of their own
   * business. The `Manager` preset does not include `role.manage`, so before this rule
   * the owner of a business could not open the role editor — the one screen they need
   * to grant themselves back anything.
   */
  it('an owner holds every permission, whatever role they sit in', () => {
    const built = buildActor(
      {
        userId: 'u', businessId: BUSINESS_A, roleId: 'r',
        // Deliberately minimal: an owner whose role grants almost nothing.
        permissions: ['menu.read'],
        venueIds: [], isOwner: true, isPlatformAdmin: false,
      },
      isPermission,
    );

    expect(built.permissions.has('role.manage')).toBe(true);
    expect(built.permissions.has('business.manage')).toBe(true);
    expect(built.permissions.has('payout.request')).toBe(true);
    expect(built.permissions.size).toBe(ALL_PERMISSIONS.length);
  });

  it('an owner cannot be locked out by editing their own role', () => {
    // The two-legal-steps dead end: strip a second role, then strip your own.
    const built = buildActor(
      {
        userId: 'u', businessId: BUSINESS_A, roleId: 'r',
        permissions: [],
        venueIds: [], isOwner: true, isPlatformAdmin: false,
      },
      isPermission,
    );
    expect(can(built, 'role.manage')).toBe('allow');
    expect(can(built, 'business.manage')).toBe('allow');
  });

  it('a non-owner is still limited to their role, so the rule is not a blanket bypass', () => {
    const built = buildActor(
      {
        userId: 'u', businessId: BUSINESS_A, roleId: 'r',
        permissions: ['menu.read'],
        venueIds: [], isOwner: false, isPlatformAdmin: false,
      },
      isPermission,
    );

    expect(built.permissions.has('menu.read')).toBe(true);
    expect(built.permissions.has('role.manage')).toBe(false);
    expect(can(built, 'role.manage')).toBe('forbidden');
  });
});
