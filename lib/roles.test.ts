import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PRESET_ROLES, type Permission } from './permissions';
import {
  PERMISSION_GROUPS,
  checkRoleDeletable,
  checkRoleSave,
  duplicatedGroupedPermissions,
  permissionsActorCannotAssign,
  permissionsActorCannotGrant,
  roleChangeEffect,
  suggestCopyName,
  ungroupedPermissions,
  validateRole,
  validateRoleName,
} from './roles';

/**
 * The role editor is where a business decides what its own staff may do. Two failure
 * modes matter more than the rest:
 *
 *   1. **Privilege escalation** — a manager grants a permission they do not hold,
 *      giving themselves or someone else more power than the owner intended.
 *   2. **Orphaning the business** — no role is left able to manage it, so nobody can
 *      ever undo the change.
 */

const role = (id: string, permissions: Permission[]) => ({ id, permissions });

describe('permission grouping — completeness', () => {
  it('every permission appears in exactly one group', () => {
    /*
     * A permission missing from every group is invisible in the editor, which means it
     * cannot be granted to anyone. A permission in two groups renders two checkboxes
     * that write the same value — confusing and a source of "why did it un-tick".
     */
    expect(ungroupedPermissions()).toEqual([]);
    expect(duplicatedGroupedPermissions()).toEqual([]);
  });

  it('the groups together cover the whole catalogue', () => {
    const grouped = PERMISSION_GROUPS.flatMap((group) => group.permissions);
    expect(grouped.sort()).toEqual([...ALL_PERMISSIONS].sort());
  });

  it('every preset holds only permissions that exist', () => {
    for (const preset of PRESET_ROLES) {
      for (const permission of preset.permissions) {
        expect(ALL_PERMISSIONS, `${preset.name} → ${permission}`).toContain(permission);
      }
    }
  });

  it('every group has a label and a description written for an owner, not an engineer', () => {
    for (const group of PERMISSION_GROUPS) {
      expect(group.label.length).toBeGreaterThan(0);
      expect(group.description.length).toBeGreaterThan(0);
      // A group named after the code prefix would be a sign the grouping leaked
      // implementation into the interface.
      expect(group.label).not.toContain('.');
    }
  });
});

describe('role validation', () => {
  it('accepts a role with a name and permissions', () => {
    const result = validateRole({ name: 'Night Porter', permissions: ['menu.read'] });
    expect(result.valid).toBe(true);
    expect(result.permissions).toEqual(['menu.read']);
  });

  it('requires a name', () => {
    const result = validateRole({ name: '   ', permissions: ['menu.read'] });
    expect(result.errors['name']).toBeTruthy();
  });

  it('rejects an over-long name', () => {
    const result = validateRole({ name: 'x'.repeat(41), permissions: ['menu.read'] });
    expect(result.errors['name']).toBeTruthy();
  });

  it('rejects a role with no permissions, which could do nothing', () => {
    const result = validateRole({ name: 'Empty', permissions: [] });
    expect(result.valid).toBe(false);
    expect(result.errors['permissions']).toBeTruthy();
  });

  it('drops unknown permission strings rather than failing the whole save', () => {
    /*
     * A stale tab submitting a since-renamed permission must not block the save. The
     * owner has no way to act on "unknown permission: order.frobnicate".
     */
    const result = validateRole({
      name: 'Mixed',
      permissions: ['menu.read', 'order.frobnicate' as Permission],
    });
    expect(result.valid).toBe(true);
    expect(result.permissions).toEqual(['menu.read']);
  });

  it('a role whose only permission is unknown is invalid', () => {
    const result = validateRole({ name: 'Ghost', permissions: ['nope.nothing' as Permission] });
    expect(result.valid).toBe(false);
    expect(result.errors['permissions']).toBeTruthy();
  });
});

describe('privilege escalation — an actor may only grant what it holds', () => {
  const managerPermissions = new Set<Permission>([
    'menu.read',
    'menu.edit',
    'order.accept',
    'staff.manage',
    'role.manage',
  ]);

  it('a non-owner cannot grant a permission it does not hold', () => {
    const refused = permissionsActorCannotGrant(managerPermissions, false, [
      'menu.read',
      'payout.request',
    ]);
    expect(refused).toEqual(['payout.request']);
  });

  it('a manager cannot grant itself business.manage', () => {
    // The escalation that matters most: taking the business over.
    const refused = permissionsActorCannotGrant(managerPermissions, false, ['business.manage']);
    expect(refused).toEqual(['business.manage']);
  });

  it('an owner may grant anything, because they already hold everything', () => {
    expect(
      permissionsActorCannotGrant(new Set<Permission>(), true, ['business.manage', 'payout.request']),
    ).toEqual([]);
  });

  it('granting only what you hold is allowed', () => {
    expect(
      permissionsActorCannotGrant(managerPermissions, false, ['menu.read', 'menu.edit']),
    ).toEqual([]);
  });

  it('an empty request is always fine', () => {
    expect(permissionsActorCannotGrant(managerPermissions, false, [])).toEqual([]);
  });
});

describe('business rules on save', () => {
  const owner = { permissions: new Set<Permission>(), isOwner: true };
  const manager = {
    permissions: new Set<Permission>(['menu.read', 'staff.manage', 'role.manage']),
    isOwner: false,
  };

  it('saving a role that keeps business.manage elsewhere is allowed', () => {
    const result = checkRoleSave(
      {
        roleId: 'role-waiter',
        allRoles: [
          role('role-waiter', ['menu.read']),
          role('role-manager', ['business.manage']),
        ],
        proposed: ['menu.read', 'order.accept'],
      },
      owner,
    );
    expect(result).toEqual({ ok: true });
  });

  it('refuses a save that would leave no role able to manage the business', () => {
    // The owner demotes the only managing role. Recovery would need a super admin.
    const result = checkRoleSave(
      {
        roleId: 'role-manager',
        allRoles: [role('role-manager', ['business.manage']), role('role-waiter', ['menu.read'])],
        proposed: ['menu.read'],
      },
      owner,
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toBe('orphans_business');
  });

  it('allows removing business.manage from one role while another keeps it', () => {
    const result = checkRoleSave(
      {
        roleId: 'role-manager',
        allRoles: [
          role('role-manager', ['business.manage']),
          role('role-owner', ['business.manage', 'menu.read']),
        ],
        proposed: ['menu.read'],
      },
      owner,
    );
    expect(result.ok).toBe(true);
  });

  it('creating a brand-new role cannot orphan the business', () => {
    // A new role adds permissions; it does not remove any.
    const result = checkRoleSave(
      {
        roleId: null,
        allRoles: [role('role-manager', ['business.manage'])],
        proposed: ['menu.read'],
      },
      owner,
    );
    expect(result.ok).toBe(true);
  });

  it('refuses a save containing a permission the actor cannot grant', () => {
    const result = checkRoleSave(
      {
        roleId: 'role-waiter',
        allRoles: [
          role('role-manager', ['business.manage']),
          role('role-waiter', ['menu.read']),
        ],
        proposed: ['menu.read', 'business.manage'],
      },
      manager,
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toBe('cannot_grant');
  });
});

describe('deleting a role', () => {
  it('refuses when staff are still assigned to it', () => {
    const result = checkRoleDeletable(
      { id: 'role-bar', permissions: ['menu.read'] },
      [
        { id: 'role-bar', permissions: ['menu.read'] },
        { id: 'role-manager', permissions: ['business.manage'] },
      ],
      3,
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.message).toContain('3');
  });

  it('uses the singular for one person', () => {
    const result = checkRoleDeletable(
      { id: 'role-bar', permissions: ['menu.read'] },
      [{ id: 'role-bar', permissions: ['menu.read'] }],
      1,
    );
    expect(result.ok === false && result.message).toContain('1 person is');
  });

  it('refuses when it is the only role that can manage the business', () => {
    const result = checkRoleDeletable(
      { id: 'role-manager', permissions: ['business.manage'] },
      [
        { id: 'role-manager', permissions: ['business.manage'] },
        { id: 'role-waiter', permissions: ['menu.read'] },
      ],
      0,
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.message).toContain('only role');
  });

  it('allows deleting an unused, non-essential role', () => {
    const result = checkRoleDeletable(
      { id: 'role-temp', permissions: ['menu.read'] },
      [
        { id: 'role-temp', permissions: ['menu.read'] },
        { id: 'role-manager', permissions: ['business.manage'] },
      ],
      0,
    );
    expect(result.ok).toBe(true);
  });
});

describe('duplicating a role', () => {
  it('suggests "(copy)" for a first duplicate', () => {
    expect(suggestCopyName('Kitchen', ['Kitchen', 'Waiter'])).toBe('Kitchen (copy)');
  });

  it('numbers subsequent copies', () => {
    expect(suggestCopyName('Kitchen', ['Kitchen', 'Kitchen (copy)'])).toBe('Kitchen (copy 2)');
    expect(suggestCopyName('Kitchen', ['Kitchen', 'Kitchen (copy)', 'Kitchen (copy 2)'])).toBe(
      'Kitchen (copy 3)',
    );
  });

  it('always returns a name not already taken', () => {
    const existing = ['Kitchen', 'Kitchen (copy)'];
    const suggestion = suggestCopyName('Kitchen', existing);
    expect(existing).not.toContain(suggestion);
  });
});

describe('assigning a role to a person — same escalation rule as designing one', () => {
  const managerPermissions = new Set<Permission>([
    'menu.read',
    'order.accept',
    'staff.manage',
    'role.manage',
  ]);

  it('lets an owner assign any role, because they already hold everything', () => {
    expect(
      permissionsActorCannotAssign(new Set<Permission>(), true, ['business.manage', 'payout.request']),
    ).toEqual([]);
  });

  it('refuses a non-owner assigning a role with permissions they do not hold', () => {
    // A manager inviting someone as "Bar manager" with payout.request would be granting
    // a permission the owner never gave the manager.
    const refused = permissionsActorCannotAssign(managerPermissions, false, [
      'menu.read',
      'payout.request',
    ]);
    expect(refused).toEqual(['payout.request']);
  });

  it('allows assigning a role whose permissions the actor also holds', () => {
    expect(
      permissionsActorCannotAssign(managerPermissions, false, ['menu.read', 'order.accept']),
    ).toEqual([]);
  });

  it('ignores unknown permission strings rather than treating them as ungrantable', () => {
    expect(
      permissionsActorCannotAssign(managerPermissions, false, ['menu.read', 'not.a.permission']),
    ).toEqual([]);
  });
});

describe('changing a member role effect', () => {
  it('clears overrides when the role actually changes', () => {
    expect(roleChangeEffect('role-waiter', 'role-bartender')).toEqual({ clearOverrides: true });
  });

  it('leaves overrides alone when the same role is saved again', () => {
    expect(roleChangeEffect('role-waiter', 'role-waiter')).toEqual({ clearOverrides: false });
  });
});

describe('role name validation on its own', () => {
  it('accepts a trimmed name and returns it trimmed', () => {
    expect(validateRoleName('  Bartender  ')).toEqual({ valid: true, name: 'Bartender' });
  });

  it('refuses an empty name', () => {
    const result = validateRoleName('   ');
    expect(result.valid).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('refuses a name over the limit', () => {
    const result = validateRoleName('x'.repeat(41));
    expect(result.valid).toBe(false);
    expect(result.error).toContain('40');
  });
});
