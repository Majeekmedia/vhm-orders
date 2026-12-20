import { describe, expect, it } from 'vitest';
import { canSeeOrderInScope, orderScopeFor, venueFilterFor } from './venue-scope';
import type { Actor } from './policy';
import type { Permission } from './permissions';

const BUSINESS = '11111111-0000-0000-0000-000000000000';
const BAR = '22222222-0000-0000-0000-000000000001';
const RESTAURANT = '33333333-0000-0000-0000-000000000002';

function actor(
  overrides: Omit<Partial<Actor>, 'permissions'> & { permissions?: Permission[] } = {},
): Actor {
  const { permissions = [], ...rest } = overrides;
  return {
    userId: 'user-1',
    businessId: BUSINESS,
    roleId: 'role-1',
    permissions: new Set<Permission>(permissions),
    venueIds: new Set<string>(),
    isOwner: false,
    isPlatformAdmin: false,
    ...rest,
  };
}

describe('orderScopeFor (FR-042)', () => {
  it('gives an owner business-wide scope regardless of venue assignment', () => {
    const owner = actor({ isOwner: true, venueIds: new Set([BAR]) });
    expect(orderScopeFor(owner)).toEqual({ kind: 'all' });
  });

  it('gives a platform admin business-wide scope', () => {
    expect(orderScopeFor(actor({ isPlatformAdmin: true }))).toEqual({ kind: 'all' });
  });

  it('gives business-wide scope to a role holding order.read.all', () => {
    const manager = actor({ permissions: ['order.read.all'], venueIds: new Set([BAR]) });
    expect(orderScopeFor(manager)).toEqual({ kind: 'all' });
  });

  it('limits a venue employee to their assigned venues', () => {
    const waiter = actor({ permissions: ['order.read.venue'], venueIds: new Set([BAR]) });
    expect(orderScopeFor(waiter)).toEqual({ kind: 'venues', venueIds: new Set([BAR]) });
  });

  it('fails closed when a venue employee has no assignment', () => {
    const waiter = actor({ permissions: ['order.read.venue'], venueIds: new Set() });
    const scope = orderScopeFor(waiter);
    expect(scope).toEqual({ kind: 'venues', venueIds: new Set() });
    expect(venueFilterFor(scope)).toEqual([]);
  });
});

describe('canSeeOrderInScope', () => {
  it('lets a business-wide scope see any order, including one with no venue', () => {
    expect(canSeeOrderInScope({ kind: 'all' }, BAR)).toBe(true);
    expect(canSeeOrderInScope({ kind: 'all' }, null)).toBe(true);
  });

  it('lets a bar-only waiter see a bar order but not a restaurant order (FR-042 acceptance)', () => {
    const barScope = orderScopeFor(actor({ permissions: ['order.read.venue'], venueIds: new Set([BAR]) }));
    expect(canSeeOrderInScope(barScope, BAR)).toBe(true);
    expect(canSeeOrderInScope(barScope, RESTAURANT)).toBe(false);
  });

  it('refuses an order with no venue to a venue-limited scope (fail closed)', () => {
    const barScope = orderScopeFor(actor({ permissions: ['order.read.venue'], venueIds: new Set([BAR]) }));
    expect(canSeeOrderInScope(barScope, null)).toBe(false);
  });
});

describe('venueFilterFor', () => {
  it('returns null for business-wide scope (no filter)', () => {
    expect(venueFilterFor({ kind: 'all' })).toBeNull();
  });

  it('returns the assigned venue ids for a limited scope', () => {
    const filter = venueFilterFor({ kind: 'venues', venueIds: new Set([BAR, RESTAURANT]) });
    expect(filter).toEqual(expect.arrayContaining([BAR, RESTAURANT]));
    expect(filter?.length).toBe(2);
  });
});
