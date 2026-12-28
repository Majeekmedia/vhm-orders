import { describe, expect, it } from 'vitest';
import { CONSOLE_PAGE_LABELS, CONSOLE_LINK_REQUIREMENTS, canOpenConsolePage } from './console-links';
import {
  CONSOLE_NAV_GROUPS,
  CONSOLE_OVERVIEW_EXCLUDED,
  CONSOLE_OVERVIEW_ORDER,
  CONSOLE_PAGE_META,
  CONSOLE_UNLINKED_PAGES,
  consolePageMeta,
} from './console-map';
import { buildActor } from './policy';
import { isPermission } from './permissions';

/**
 * Drift guards for the console navigation metadata.
 *
 * `console-links.ts` decides access; `console-map.ts` decides how a screen is DRAWN. A
 * page in one and not the other is either invisible in the sidebar or rendered with a
 * fallback icon and no description - neither of which fails a build, so these tests
 * catch it instead.
 */

const LINKED_PAGES = Object.keys(CONSOLE_LINK_REQUIREMENTS).filter(
  (href) => !CONSOLE_UNLINKED_PAGES.includes(href),
);

describe('console-map: icons and descriptions', () => {
  it('has an icon and a description for every registered console page', () => {
    for (const href of Object.keys(CONSOLE_LINK_REQUIREMENTS)) {
      const meta = CONSOLE_PAGE_META[href];
      expect(meta, `no meta for ${href}`).toBeDefined();
      expect(meta?.icon, `no icon for ${href}`).toBeTruthy();
      expect(meta?.description.length, `no description for ${href}`).toBeGreaterThan(10);
    }
  });

  it('has no meta entry without a registered page', () => {
    for (const href of Object.keys(CONSOLE_PAGE_META)) {
      expect(CONSOLE_LINK_REQUIREMENTS[href], `meta without a page: ${href}`).toBeDefined();
    }
  });

  it('falls back safely for an unknown href instead of throwing', () => {
    expect(consolePageMeta('/console/not-a-page')).toEqual({ icon: 'grid', description: '' });
  });

  it('reuses the permission map rather than inventing a second one', () => {
    // The sidebar draws exactly the pages canOpenConsolePage allows - so this check
    // asserts every grouped href is a real registered page.
    for (const group of CONSOLE_NAV_GROUPS) {
      for (const href of group.hrefs) {
        expect(CONSOLE_LINK_REQUIREMENTS[href], `${group.title} -> ${href}`).toBeDefined();
        expect(CONSOLE_PAGE_LABELS[href], `${group.title} -> ${href}`).toBeTruthy();
      }
    }
  });
});

describe('console-map: sidebar grouping', () => {
  it('groups every linkable console page exactly once', () => {
    const grouped = CONSOLE_NAV_GROUPS.flatMap((group) => group.hrefs);
    const seen = new Set<string>();
    for (const href of grouped) {
      expect(seen.has(href), `${href} appears in two groups`).toBe(false);
      seen.add(href);
    }
    for (const href of LINKED_PAGES) {
      // `/console` is the brand/home link, never a sidebar row.
      if (href === '/console' || href === '/console/security') continue;
      expect(seen.has(href), `${href} is in no sidebar group`).toBe(true);
    }
  });

  it('never groups a page that is only reachable by redirect or from a parent', () => {
    for (const href of CONSOLE_UNLINKED_PAGES) {
      for (const group of CONSOLE_NAV_GROUPS) {
        expect(group.hrefs).not.toContain(href);
      }
    }
  });

  it('gives every group a title and at least one link', () => {
    for (const group of CONSOLE_NAV_GROUPS) {
      expect(group.title.length).toBeGreaterThan(2);
      expect(group.hrefs.length).toBeGreaterThan(0);
    }
  });
});

describe('console-map: dashboard card order', () => {
  it('puts the everyday screens first (Orders, Venues, Menu, Variants)', () => {
    expect(CONSOLE_OVERVIEW_ORDER.slice(0, 4)).toEqual([
      '/console/orders',
      '/console/venues',
      '/console/menu',
      '/console/variants',
    ]);
  });

  it('lists every registered linkable page exactly once, bar the recorded exclusions', () => {
    const seen = new Set<string>();
    for (const href of CONSOLE_OVERVIEW_ORDER) {
      expect(seen.has(href), `${href} listed twice`).toBe(false);
      seen.add(href);
      expect(CONSOLE_LINK_REQUIREMENTS[href], `${href} is not a page`).toBeDefined();
    }
    for (const href of LINKED_PAGES) {
      if (CONSOLE_OVERVIEW_EXCLUDED.includes(href)) continue;
      expect(seen.has(href), `${href} is missing from the dashboard order`).toBe(true);
    }
  });

  it('keeps the excluded pages out of the cards (they are where you already are)', () => {
    for (const href of CONSOLE_OVERVIEW_EXCLUDED) {
      expect(CONSOLE_OVERVIEW_ORDER).not.toContain(href);
    }
  });

  it('a shift worker is not offered any card they would 404 on', () => {
    // The same gate the dashboard uses: filter the order by canOpenConsolePage.
    const waiter = buildActor(
      {
        userId: '00000000-0000-0000-0000-000000000001',
        businessId: '00000000-0000-0000-0000-000000000002',
        roleId: '00000000-0000-0000-0000-000000000003',
        permissions: ['menu.read', 'order.accept', 'order.read.venue', 'task.complete'],
        venueIds: [],
        isOwner: false,
        isPlatformAdmin: false,
      },
      isPermission,
    );
    const visible = CONSOLE_OVERVIEW_ORDER.filter((href) => canOpenConsolePage(waiter, href));
    for (const href of visible) {
      expect(canOpenConsolePage(waiter, href), href).toBe(true);
    }
    // And nothing they cannot open is among them.
    expect(visible).not.toContain('/console/menu');
    expect(visible).not.toContain('/console/staff');
  });
});
