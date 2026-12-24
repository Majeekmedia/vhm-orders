import { describe, expect, it } from 'vitest';
import { buildActor, type Actor } from './policy';
import { CONSOLE_LINK_REQUIREMENTS, canOpenConsolePage } from './console-links';
import { isPermission } from './permissions';

function actorWith(permissions: readonly string[], isOwner = false): Actor {
  return buildActor(
    {
      userId: '00000000-0000-0000-0000-000000000001',
      businessId: '00000000-0000-0000-0000-000000000002',
      roleId: '00000000-0000-0000-0000-000000000003',
      permissions,
      venueIds: [],
      isOwner,
      isPlatformAdmin: false,
    },
    isPermission,
  );
}

const waiter = actorWith([
  'menu.read',
  'order.accept',
  'order.create.staff',
  'order.read.venue',
  'order.serve',
  'session.close',
  'session.open',
  'task.complete',
]);

describe('console nav link gating', () => {
  it('a waiter is not offered Menu or Venues (they would 404)', () => {
    expect(canOpenConsolePage(waiter, '/console/venues')).toBe(false);
    expect(canOpenConsolePage(waiter, '/console/menu')).toBe(false);
    expect(canOpenConsolePage(waiter, '/console/staff')).toBe(false);
  });

  it('a waiter keeps the board, take-order and tasks links', () => {
    expect(canOpenConsolePage(waiter, '/console/orders')).toBe(true);
    expect(canOpenConsolePage(waiter, '/console/orders/take')).toBe(true);
    expect(canOpenConsolePage(waiter, '/console/tasks')).toBe(true);
  });

  it('an owner may open every registered page', () => {
    const owner = actorWith([], true);
    for (const href of Object.keys(CONSOLE_LINK_REQUIREMENTS)) {
      expect(canOpenConsolePage(owner, href), href).toBe(true);
    }
  });

  it('an unregistered page is hidden (fail closed)', () => {
    expect(canOpenConsolePage(waiter, '/console/not-a-page')).toBe(false);
  });
});
