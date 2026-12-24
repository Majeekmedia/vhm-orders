import { describe, expect, it } from 'vitest';
import {
  describePermissions,
  effectivePermissions,
  overridesFromSelection,
} from './member-permissions';
import { ALL_PERMISSIONS } from './permissions';

describe('effectivePermissions (client decision 2026-12-24)', () => {
  it('returns the role permissions when there are no overrides', () => {
    const result = effectivePermissions(['menu.read', 'order.prepare'], [], false);
    expect([...result].sort()).toEqual(['menu.read', 'order.prepare']);
  });

  it('adds a permission granted for this one person', () => {
    const result = effectivePermissions(
      ['menu.read'],
      [{ permission: 'stock.adjust', granted: true }],
      false,
    );
    expect(result.has('stock.adjust')).toBe(true);
    expect(result.has('menu.read')).toBe(true);
  });

  it('removes a permission taken away from this one person', () => {
    const result = effectivePermissions(
      ['menu.read', 'menu.edit'],
      [{ permission: 'menu.edit', granted: false }],
      false,
    );
    expect(result.has('menu.edit')).toBe(false);
    expect(result.has('menu.read')).toBe(true);
  });

  it('ignores an unknown permission string in an override', () => {
    const result = effectivePermissions(
      ['menu.read'],
      [{ permission: 'not.a.real.permission', granted: true }],
      false,
    );
    expect([...result]).toEqual(['menu.read']);
  });

  it('gives the owner every permission and ignores overrides', () => {
    const result = effectivePermissions(
      ['menu.read'],
      [{ permission: 'menu.read', granted: false }],
      true,
    );
    expect(result.size).toBe(ALL_PERMISSIONS.length);
    expect(result.has('menu.read')).toBe(true);
  });
});

describe('describePermissions', () => {
  it('marks a role permission as role, an added one as added, a removed one as removed', () => {
    const rows = describePermissions(
      ['menu.read', 'menu.edit'],
      [
        { permission: 'stock.adjust', granted: true },
        { permission: 'menu.edit', granted: false },
      ],
    );
    const byPermission = new Map(rows.map((row) => [row.permission, row.state]));
    expect(byPermission.get('menu.read')).toBe('role');
    expect(byPermission.get('menu.edit')).toBe('removed');
    expect(byPermission.get('stock.adjust')).toBe('added');
    expect(byPermission.get('payout.request')).toBe('none');
  });
});

describe('overridesFromSelection', () => {
  it('stores only the difference between the role and what was ticked', () => {
    const overrides = overridesFromSelection(
      ['menu.read', 'menu.edit'],
      ['menu.read', 'stock.adjust'],
    );
    expect(overrides).toEqual(
      expect.arrayContaining([
        { permission: 'menu.edit', granted: false },
        { permission: 'stock.adjust', granted: true },
      ]),
    );
    expect(overrides.length).toBe(2);
  });

  it('stores nothing when the selection matches the role exactly', () => {
    expect(overridesFromSelection(['menu.read'], ['menu.read'])).toEqual([]);
  });
});
