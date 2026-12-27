import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  PRESET_ROLES,
  REQUIRED_BUSINESS_PERMISSION,
  filterValidPermissions,
  isPermission,
  permissionDescription,
  permissionLabel,
} from './permissions';

describe('permission declarations', () => {
  it('declares a label and a description for every permission', () => {
    for (const [key, definition] of Object.entries(PERMISSIONS)) {
      expect(definition.label, `${key} needs a label`).toBeTruthy();
      expect(definition.label.length, `${key} label is too short`).toBeGreaterThan(3);
      expect(definition.description, `${key} needs a description`).toBeTruthy();
      expect(definition.description.length, `${key} description is too short`).toBeGreaterThan(10);
    }
  });

  it('writes labels for a non-technical reader, not as permission keys', () => {
    // Client feedback (2026-12-27): business owners could not tell what a permission
    // meant. A label that simply repeats the key ("menu.edit") is the exact failure
    // mode this guards against.
    for (const [key, definition] of Object.entries(PERMISSIONS)) {
      expect(definition.label, `${key} label must not be the raw key`).not.toBe(key);
      expect(definition.label, `${key} label must not contain a dot`).not.toContain('.');
      expect(definition.label, `${key} label must not use underscores`).not.toContain('_');
    }
  });

  it('gives every permission a distinct label', () => {
    // Two checkboxes with the same name would be indistinguishable in the role editor.
    const labels = Object.values(PERMISSIONS).map((definition) => definition.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('uses resource.verb naming', () => {
    // Segments may use underscores (`service_point.activate`) because the resource
    // name mirrors a table. The rule being enforced is "at least two dot-separated
    // segments, lowercase, with a verb last" — not a ban on underscores.
    for (const key of ALL_PERMISSIONS) {
      const segments = key.split('.');
      expect(segments.length, `${key} needs at least resource.verb`).toBeGreaterThanOrEqual(2);
      for (const segment of segments) {
        expect(segment, `${key} segment "${segment}" must be lowercase`).toMatch(/^[a-z][a-z_]*$/);
      }
    }
  });

  it('is stable — no duplicate keys can exist in an object, but assert the list matches', () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });
});

describe('preset roles', () => {
  it('defines exactly the documented presets, including Bartender', () => {
    expect(PRESET_ROLES.map((r) => r.name)).toEqual([
      'Manager', 'Waiter', 'Bartender', 'Kitchen', 'Cashier', 'Front Desk',
    ]);
  });

  it('only references permissions that actually exist', () => {
    for (const role of PRESET_ROLES) {
      for (const permission of role.permissions) {
        expect(isPermission(permission), `${role.name} references unknown "${permission}"`).toBe(true);
      }
    }
  });

  it('gives at least one preset the required admin permission', () => {
    const holders = PRESET_ROLES.filter((r) => r.permissions.includes(REQUIRED_BUSINESS_PERMISSION));
    expect(holders.length).toBeGreaterThan(0);
  });

  it('does not give Kitchen, Waiter or Bartender any money permission', () => {
    // This is the concrete promise in the permission table: kitchen and bar staff never
    // see payment data. If someone adds 'wallet.view' here, this test fails.
    const money: string[] = [
      'payment.refund', 'wallet.view', 'payout.request',
    ];
    for (const name of ['Kitchen', 'Waiter', 'Bartender']) {
      const role = PRESET_ROLES.find((r) => r.name === name)!;
      for (const permission of money) {
        expect(role.permissions, `${name} must not have ${permission}`).not.toContain(permission);
      }
    }
  });

  it('does not give Kitchen permission to cancel an order', () => {
    const kitchen = PRESET_ROLES.find((r) => r.name === 'Kitchen')!;
    expect(kitchen.permissions).not.toContain('order.cancel');
    expect(kitchen.permissions).not.toContain('order.reject');
  });

  it('does not let a Waiter read other venues', () => {
    const waiter = PRESET_ROLES.find((r) => r.name === 'Waiter')!;
    expect(waiter.permissions).toContain('order.read.venue');
    expect(waiter.permissions).not.toContain('order.read.all');
  });

  it('gives a Bartender a station-scoped board and the bar workflow, not business-wide reads', () => {
    const bartender = PRESET_ROLES.find((r) => r.name === 'Bartender')!;
    // Station scope is what sends bar tickets to the bartender (D14/FR-042a).
    expect(bartender.permissions).toContain('order.read.station');
    // Not business-wide and not venue-wide: a bartender works their station's tickets.
    expect(bartender.permissions).not.toContain('order.read.all');
    expect(bartender.permissions).not.toContain('order.read.venue');
    // The workflow a bar needs: accept, prepare, ready, serve.
    for (const permission of ['order.accept', 'order.prepare', 'order.ready', 'order.serve', 'menu.read', 'task.complete']) {
      expect(bartender.permissions, permission).toContain(permission);
    }
  });
});

describe('isPermission', () => {
  it('accepts a declared permission', () => {
    expect(isPermission('order.accept')).toBe(true);
  });

  it('rejects an unknown string', () => {
    expect(isPermission('order.teleport')).toBe(false);
    expect(isPermission('')).toBe(false);
    expect(isPermission('toString')).toBe(false);
    expect(isPermission('__proto__')).toBe(false);
  });
});

describe('filterValidPermissions', () => {
  it('keeps known permissions and drops unknown ones', () => {
    expect(
      filterValidPermissions(['order.accept', 'bogus.permission', 'menu.read']),
    ).toEqual(['order.accept', 'menu.read']);
  });

  it('returns an empty array for entirely invalid input', () => {
    expect(filterValidPermissions(['a', 'b'])).toEqual([]);
  });
});

describe('permissionLabel and permissionDescription', () => {
  it('returns the plain-language label for a known permission', () => {
    expect(permissionLabel('menu.edit')).toBe('Edit the menu');
    expect(permissionLabel('order.read.station')).toBe('See orders for their station');
  });

  it('returns the explanation for a known permission', () => {
    expect(permissionDescription('menu.edit')).toContain('categories');
  });

  it('falls back to the raw key and an empty explanation for an unknown one', () => {
    // A stale permission left in an old role row must still render something.
    expect(permissionLabel('legacy.thing')).toBe('legacy.thing');
    expect(permissionDescription('legacy.thing')).toBe('');
  });
});
