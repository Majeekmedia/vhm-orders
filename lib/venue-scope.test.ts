import { describe, expect, it } from 'vitest';
import {
  canSeeOrderByStation,
  canSeeOrderInScope,
  orderScopeFor,
  stationFilterFor,
  venueFilterFor,
} from './venue-scope';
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
    stationIds: new Set<string>(),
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

describe('station scope (client decision 2026-12-24)', () => {
  const BAR_STATION = '44444444-0000-0000-0000-000000000001';
  const KITCHEN_STATION = '55555555-0000-0000-0000-000000000002';

  it('gives a station worker a stations scope, not a venue scope', () => {
    const cook = actor({
      permissions: ['order.read.station'],
      venueIds: new Set([RESTAURANT]),
      stationIds: new Set([KITCHEN_STATION]),
    });
    expect(orderScopeFor(cook)).toEqual({
      kind: 'stations',
      stationIds: new Set([KITCHEN_STATION]),
      venueIds: new Set([RESTAURANT]),
    });
  });

  it('lets a bartender see a bar-ticket order but not a kitchen-only order', () => {
    const scope = orderScopeFor(
      actor({
        permissions: ['order.read.station'],
        venueIds: new Set([BAR]),
        stationIds: new Set([BAR_STATION]),
      }),
    );
    expect(canSeeOrderByStation(scope, [BAR_STATION])).toBe(true);
    expect(canSeeOrderByStation(scope, [KITCHEN_STATION])).toBe(false);
    expect(canSeeOrderByStation(scope, [BAR_STATION, KITCHEN_STATION])).toBe(true);
  });

  it('fails closed when a station worker has no station assigned', () => {
    const scope = orderScopeFor(
      actor({ permissions: ['order.read.station'], venueIds: new Set([BAR]), stationIds: new Set() }),
    );
    expect(stationFilterFor(scope)).toEqual([]);
    expect(canSeeOrderByStation(scope, [BAR_STATION])).toBe(false);
  });

  it('scopes a station worker with no venue assignment by station alone (Bartender preset)', () => {
    // Dora's bar: assigned to the Bar station, no venue. Before 2026-12-27 the empty
    // venue set zeroed the board, so a newly assigned Bartender saw nothing.
    const stationOnly = orderScopeFor(
      actor({ permissions: ['order.read.station'], stationIds: new Set([BAR_STATION]) }),
    );
    expect(venueFilterFor(stationOnly)).toBeNull();
    expect(canSeeOrderInScope(stationOnly, BAR)).toBe(true);
    expect(canSeeOrderInScope(stationOnly, null)).toBe(true);
    // The station still decides which tickets, so a kitchen-only order stays hidden.
    expect(canSeeOrderByStation(stationOnly, [BAR_STATION])).toBe(true);
    expect(canSeeOrderByStation(stationOnly, [KITCHEN_STATION])).toBe(false);
  });

  it('still applies the venue bound when a station worker also has venues', () => {
    const both = orderScopeFor(
      actor({
        permissions: ['order.read.station'],
        venueIds: new Set([BAR]),
        stationIds: new Set([BAR_STATION]),
      }),
    );
    expect(venueFilterFor(both)).toEqual([BAR]);
    expect(canSeeOrderInScope(both, BAR)).toBe(true);
    expect(canSeeOrderInScope(both, RESTAURANT)).toBe(false);
  });

  it('does not apply a station filter to a business-wide scope', () => {
    const scope = orderScopeFor(actor({ permissions: ['order.read.all'] }));
    expect(stationFilterFor(scope)).toBeNull();
    expect(canSeeOrderByStation(scope, [BAR_STATION])).toBe(true);
  });

  it('order.read.all outranks order.read.station', () => {
    const manager = actor({
      permissions: ['order.read.all', 'order.read.station'],
      stationIds: new Set([BAR_STATION]),
    });
    expect(orderScopeFor(manager)).toEqual({ kind: 'all' });
  });
});
