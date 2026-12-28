import { describe, expect, it } from 'vitest';
import {
  canEditCategories,
  canEditItemInScope,
  canEditVenueAvailability,
  editableItemIds,
  menuEditScopeFor,
} from './station-scope';
import type { Actor } from './policy';
import type { Permission } from './permissions';

const BUSINESS = '11111111-0000-0000-0000-000000000000';
const BAR = '22222222-0000-0000-0000-000000000001';
const KITCHEN = '33333333-0000-0000-0000-000000000002';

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

describe('menuEditScopeFor (client request 2026-12-28)', () => {
  it('gives an owner the whole menu, whatever their role row holds', () => {
    expect(menuEditScopeFor(actor({ isOwner: true }))).toEqual({ kind: 'all' });
  });

  it('gives a platform admin the whole menu', () => {
    expect(menuEditScopeFor(actor({ isPlatformAdmin: true }))).toEqual({ kind: 'all' });
  });

  it('gives menu.edit the whole menu', () => {
    expect(menuEditScopeFor(actor({ permissions: ['menu.edit'] }))).toEqual({ kind: 'all' });
  });

  it('narrows menu.edit.station to the stations the person works', () => {
    const scope = menuEditScopeFor(
      actor({ permissions: ['menu.edit.station'], stationIds: new Set([BAR]) }),
    );
    expect(scope.kind).toBe('stations');
    if (scope.kind === 'stations') {
      expect([...scope.stationIds]).toEqual([BAR]);
    }
  });

  it('lets menu.edit beat menu.edit.station when a role somehow holds both', () => {
    // The wider grant wins, exactly as order.read.all beats order.read.venue.
    const scope = menuEditScopeFor(
      actor({ permissions: ['menu.edit', 'menu.edit.station'], stationIds: new Set([BAR]) }),
    );
    expect(scope).toEqual({ kind: 'all' });
  });

  it('gives an actor with neither permission no menu edit at all', () => {
    expect(menuEditScopeFor(actor({ permissions: ['menu.read'] }))).toEqual({ kind: 'none' });
  });

  it('a station editor with no station assigned edits nothing (fail closed)', () => {
    const scope = menuEditScopeFor(actor({ permissions: ['menu.edit.station'], stationIds: new Set() }));
    expect(scope.kind).toBe('stations');
    if (scope.kind === 'stations') {
      expect(scope.stationIds.size).toBe(0);
    }
    // ...and every item check fails
    expect(canEditItemInScope(scope, BAR)).toBe(false);
    expect(canEditItemInScope(scope, null)).toBe(false);
  });
});

describe('canEditItemInScope', () => {
  const barEditor = menuEditScopeFor(
    actor({ permissions: ['menu.edit.station'], stationIds: new Set([BAR]) }),
  );
  const fullEditor = menuEditScopeFor(actor({ permissions: ['menu.edit'] }));
  const nobody = menuEditScopeFor(actor({ permissions: ['menu.read'] }));

  it('a station editor may edit their own station’s items', () => {
    expect(canEditItemInScope(barEditor, BAR)).toBe(true);
  });

  it('a station editor may NOT edit another station’s items', () => {
    expect(canEditItemInScope(barEditor, KITCHEN)).toBe(false);
  });

  it('a station editor may NOT edit an item with no station (cannot prove it is theirs)', () => {
    expect(canEditItemInScope(barEditor, null)).toBe(false);
  });

  it('a whole-menu editor may edit any item, with or without a station', () => {
    expect(canEditItemInScope(fullEditor, BAR)).toBe(true);
    expect(canEditItemInScope(fullEditor, null)).toBe(true);
  });

  it('an actor with neither permission may edit nothing', () => {
    expect(canEditItemInScope(nobody, BAR)).toBe(false);
    expect(canEditItemInScope(nobody, null)).toBe(false);
  });
});

describe('categories and venue availability need the whole menu', () => {
  const barEditor = menuEditScopeFor(
    actor({ permissions: ['menu.edit.station'], stationIds: new Set([BAR]) }),
  );
  const fullEditor = menuEditScopeFor(actor({ permissions: ['menu.edit'] }));

  it('a station editor may not change categories', () => {
    expect(canEditCategories(barEditor)).toBe(false);
  });

  it('a station editor may not change per-venue availability or pricing', () => {
    expect(canEditVenueAvailability(barEditor)).toBe(false);
  });

  it('a whole-menu editor may do both', () => {
    expect(canEditCategories(fullEditor)).toBe(true);
    expect(canEditVenueAvailability(fullEditor)).toBe(true);
  });
});

describe('editableItemIds', () => {
  const items = [
    { id: 'drink-1', stationId: BAR },
    { id: 'drink-2', stationId: BAR },
    { id: 'meal-1', stationId: KITCHEN },
    { id: 'unassigned', stationId: null },
  ];

  it('returns only the items of the editor’s station', () => {
    const scope = menuEditScopeFor(
      actor({ permissions: ['menu.edit.station'], stationIds: new Set([BAR]) }),
    );
    expect(editableItemIds(scope, items)).toEqual(['drink-1', 'drink-2']);
  });

  it('returns every item for a whole-menu editor', () => {
    const scope = menuEditScopeFor(actor({ permissions: ['menu.edit'] }));
    expect(editableItemIds(scope, items)).toHaveLength(4);
  });

  it('returns nothing for an editor without menu rights', () => {
    const scope = menuEditScopeFor(actor({ permissions: ['menu.read'] }));
    expect(editableItemIds(scope, items)).toEqual([]);
  });
});
