import { describe, expect, it } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildActor, type Actor } from './policy';
import {
  CONSOLE_BOTTOM_NAV_MAX,
  CONSOLE_LINK_REQUIREMENTS,
  CONSOLE_PAGE_LABELS,
  CONSOLE_PRIMARY_NAV,
  CONSOLE_RELATED,
  bottomNavHrefsFor,
  canOpenConsolePage,
  consoleHomeHref,
  consoleHomeLabel,
  navShortLabel,
  primaryNavFor,
  relatedLinksFor,
} from './console-links';
import { CONSOLE_NAV_GROUPS } from './console-map';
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

  it('a shift worker may still reach /console (it redirects them to the board)', () => {
    // Before 2026-12-27 this was false for a waiter, yet the orders page gated its
    // "Back to console" link on it - so a waiter saw a link that bounced them right
    // back to the board. /console is now a real destination for every member.
    expect(canOpenConsolePage(waiter, '/console')).toBe(true);
  });

  it('a shift worker goes home to the board, a manager to the overview', () => {
    // Waiter: no report.sales, so the overview would redirect; the board is home.
    expect(consoleHomeHref(waiter)).toBe('/console/orders');
    expect(consoleHomeLabel(waiter)).toBe('Back to the board');

    // An owner/manager sees the dashboard, so the overview is home.
    const owner = actorWith([], true);
    expect(consoleHomeHref(owner)).toBe('/console');
    expect(consoleHomeLabel(owner)).toBe('Back to console');
  });

  it('a role with no console page at all lands on /console, which explains the fix', () => {
    // A freshly-made role with only menu.read opens neither the board nor tasks, so
    // the overview page shows "your role has no console pages yet" instead of a 404.
    const bare = actorWith(['menu.read']);
    expect(consoleHomeHref(bare)).toBe('/console');
    expect(canOpenConsolePage(bare, '/console/orders')).toBe(false);
  });

  it('any member may open their own security page', () => {
    expect(canOpenConsolePage(waiter, '/console/security')).toBe(true);
    expect(canOpenConsolePage(actorWith(['menu.read']), '/console/security')).toBe(true);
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

describe('console page labels', () => {
  it('labels every registered page', () => {
    for (const href of Object.keys(CONSOLE_LINK_REQUIREMENTS)) {
      expect(CONSOLE_PAGE_LABELS[href], `no label for ${href}`).toBeTruthy();
    }
  });

  it('has no label without a registered page (a label must point somewhere real)', () => {
    for (const href of Object.keys(CONSOLE_PAGE_LABELS)) {
      expect(CONSOLE_LINK_REQUIREMENTS[href], `labelled but unregistered: ${href}`).toBeDefined();
    }
  });
});

describe('related links (quick links between pages)', () => {
  const owner = actorWith([], true);

  it('offers the Menu page its add-on, variant, availability and stock neighbours', () => {
    const links = relatedLinksFor(owner, '/console/menu').map((link) => link.href);
    expect(links).toContain('/console/addons');
    expect(links).toContain('/console/extras');
    expect(links).toContain('/console/variants');
    expect(links).toContain('/console/venue-menu');
    expect(links).toContain('/console/stock');
  });

  it('never links the page you are already on', () => {
    for (const current of Object.keys(CONSOLE_RELATED)) {
      const links = relatedLinksFor(owner, current).map((link) => link.href);
      expect(links, current).not.toContain(current);
    }
  });

  it('only ever links pages this actor may actually open', () => {
    // A waiter holds no menu.edit or staff.manage, so no related link may point at a
    // page whose own guard would 404 them - a link that 404s is worse than no link.
    for (const current of Object.keys(CONSOLE_RELATED)) {
      for (const link of relatedLinksFor(waiter, current)) {
        expect(canOpenConsolePage(waiter, link.href), `${current} -> ${link.href}`).toBe(true);
      }
    }
  });

  it('gives a waiter no menu or settings links at all', () => {
    const links = relatedLinksFor(waiter, '/console/orders').map((link) => link.href);
    expect(links).toContain('/console/orders/take');
    expect(links).not.toContain('/console/menu');
    expect(links).not.toContain('/console/staff');
  });

  it('every related target is a registered page, so no link is a dead end', () => {
    for (const [current, targets] of Object.entries(CONSOLE_RELATED)) {
      for (const href of targets) {
        expect(CONSOLE_LINK_REQUIREMENTS[href], `${current} -> ${href}`).toBeDefined();
        expect(CONSOLE_PAGE_LABELS[href], `${current} -> ${href}`).toBeTruthy();
      }
    }
  });

  it('every related target is labelled, so no link renders a raw path', () => {
    for (const targets of Object.values(CONSOLE_RELATED)) {
      for (const href of targets) {
        expect(CONSOLE_PAGE_LABELS[href], href).toBeTruthy();
      }
    }
  });

  it('a shift worker is sent to their real home, not the overview that would bounce them', () => {
    // `/console` is open to every member but only renders a dashboard for report.sales.
    // For a waiter the related list substitutes the board, which is where they work.
    const links = relatedLinksFor(waiter, '/console/security').map((link) => link.href);
    expect(links).toEqual(['/console/orders']);
  });
});

describe('primary navigation', () => {
  it('gives an owner the whole primary set, dashboard last', () => {
    const hrefs = primaryNavFor(actorWith([], true)).map((link) => link.href);
    expect(hrefs).toEqual([
      '/console/orders',
      '/console/orders/take',
      '/console/tasks',
      '/console/menu',
      '/console/venues',
      '/console',
    ]);
  });

  it('gives a waiter the board, take-order and tasks - and no Console tab', () => {
    // The Console tab is dropped because /console redirects a waiter back to the board
    // they are already on. A tab that goes nowhere is worse than one fewer tab.
    const hrefs = primaryNavFor(waiter).map((link) => link.href);
    expect(hrefs).toEqual(['/console/orders', '/console/orders/take', '/console/tasks']);
  });

  it('never offers a tab the actor would 404 on', () => {
    for (const link of primaryNavFor(waiter)) {
      expect(canOpenConsolePage(waiter, link.href), link.href).toBe(true);
    }
  });

  it('labels every primary target', () => {
    for (const link of primaryNavFor(actorWith([], true))) {
      expect(link.label).toBeTruthy();
    }
  });

  it('has a one-word tab label for every primary item, short enough for a 360px bar', () => {
    for (const href of CONSOLE_PRIMARY_NAV) {
      const short = navShortLabel(href);
      expect(short, href).toBeTruthy();
      expect(short.length, `${href} tab label "${short}" is too long for a tab`).toBeLessThanOrEqual(12);
      expect(short, `${href} tab label must not be a raw path`).not.toContain('/');
    }
  });
});

describe('phone tab bar (bottomNavHrefsFor)', () => {
  const owner = actorWith([], true);

  it('gives an owner five tabs: Orders, Tasks, Menu, Venues, Console', () => {
    // The design reference's suggested primary bar, and the reason Take is trimmed:
    // an owner has six primary screens and a 360px bar fits five.
    expect(bottomNavHrefsFor(owner)).toEqual([
      '/console/orders',
      '/console/tasks',
      '/console/menu',
      '/console/venues',
      '/console',
    ]);
  });

  it('gives a shift worker Orders, Take and Tasks - the whole day', () => {
    // The regression this rule exists for: a hardcoded tab list dropped "Take an
    // order", and a waiter's bar fell to two tabs.
    expect(bottomNavHrefsFor(waiter)).toEqual([
      '/console/orders',
      '/console/orders/take',
      '/console/tasks',
    ]);
  });

  it('never offers a tab the actor would 404 on', () => {
    for (const actor of [owner, waiter]) {
      for (const href of bottomNavHrefsFor(actor)) {
        expect(canOpenConsolePage(actor, href), href).toBe(true);
      }
    }
  });

  it('never exceeds the cap, for any role', () => {
    for (const actor of [owner, waiter, actorWith(['menu.read'], true)]) {
      expect(bottomNavHrefsFor(actor).length).toBeLessThanOrEqual(CONSOLE_BOTTOM_NAV_MAX);
    }
  });

  it('puts back every primary page the bar had to drop, in the drawer list', () => {
    // The bar is a shortcut, not the whole map: anything trimmed must still be
    // reachable from the grouped nav the drawer renders.
    const grouped = CONSOLE_NAV_GROUPS.flatMap((group) => group.hrefs);
    for (const link of primaryNavFor(owner)) {
      if (bottomNavHrefsFor(owner).includes(link.href)) continue;
      expect(grouped, `${link.href} is not in the bar AND not in the drawer`).toContain(link.href);
    }
  });
});
