import { describe, expect, it } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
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

  it('every console page is registered in the link map (no page can be silently hidden)', () => {
    // Walk app/console and collect every directory that holds a page.tsx, mapped to
    // its /console/... href. A page that exists but is not in CONSOLE_LINK_REQUIREMENTS
    // would be invisible in the nav (fail closed) - this test catches that drift.
    const root = join(process.cwd(), 'app', 'console');
    const found: string[] = [];
    const walk = (dir: string, rel: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (!statSync(full).isDirectory()) continue;
        const next = rel === '' ? entry : `${rel}/${entry}`;
        if (readdirSync(full).includes('page.tsx')) found.push(`/console/${next}`);
        walk(full, next);
      }
    };
    walk(root, '');
    // Root overview is at /console (rel === '' is the page.tsx directly in app/console).
    if (readdirSync(root).includes('page.tsx')) found.push('/console');
    expect(found.length).toBeGreaterThan(0);
    for (const href of found) {
      expect(CONSOLE_LINK_REQUIREMENTS[href], `missing link-map entry for ${href}`).toBeDefined();
    }
  });
});
