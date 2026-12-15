import { describe, expect, it } from 'vitest';
import {
  MAX_LINES,
  REJECT_CANCEL_REASONS,
  buildTickets,
  canTransitionFulfilment,
  formatReference,
  isOpenForFulfilment,
  isRefundDecision,
  isRejectCancelReason,
  priceBasket,
  rejectCancelReasonLabel,
  type OrderCatalogue,
  type PlaceOrderInput,
  type PricedLine,
} from './orders';
import type { CatalogueItem } from './catalogue';

/**
 * The state machine and the basket pricing. Both are places where a mistake reaches a
 * customer: a wrong transition shows a dish as ready when it is not, and a wrong total
 * charges the wrong money.
 */

const BUSINESS = 'biz-1';
const KITCHEN = 'station-kitchen';
const BAR = 'station-bar';
const VENUE_BAR = 'venue-bar';

function item(overrides: Partial<CatalogueItem> & Record<string, unknown> = {}): CatalogueItem {
  return {
    id: 'item-1',
    businessId: BUSINESS,
    categoryId: 'cat-1',
    name: 'Jollof Rice',
    basePriceKobo: 500_000,
    status: 'active',
    isStockTracked: false,
    stockQty: 0,
    lowStockThreshold: 0,
    stationId: KITCHEN,
    stationName: 'Kitchen',
    ...overrides,
  } as CatalogueItem;
}

function catalogue(overrides: Partial<OrderCatalogue> = {}): OrderCatalogue {
  return {
    items: [item()],
    variants: [],
    modifierGroups: [],
    modifiers: [],
    itemModifierGroupIds: {},
    overrides: [],
    categoryStatusByItem: { 'item-1': 'active' },
    ...overrides,
  };
}

function order(overrides: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    businessId: BUSINESS,
    venueId: null,
    servicePointId: null,
    orderSessionId: null,
    channel: 'customer_qr',
    lines: [{ itemId: 'item-1', quantity: 1 }],
    ...overrides,
  };
}

describe('fulfilment state machine', () => {
  it('allows the happy path end to end', () => {
    const path = ['new', 'accepted', 'preparing', 'ready', 'served', 'completed'] as const;
    for (let index = 0; index < path.length - 1; index += 1) {
      // `noUncheckedIndexedAccess` makes each index possibly-undefined; the loop bounds
      // guarantee it is not, and the non-null assertion documents that.
      const from = path[index]!;
      const to = path[index + 1]!;
      expect(canTransitionFulfilment(from, to), `${from} → ${to}`).toBe(true);
    }
  });

  it('refuses backwards transitions', () => {
    expect(canTransitionFulfilment('preparing', 'new')).toBe(false);
    expect(canTransitionFulfilment('ready', 'preparing')).toBe(false);
    expect(canTransitionFulfilment('served', 'new')).toBe(false);
  });

  it('refuses skipping a step the kitchen would notice', () => {
    // Jumping new → ready would hide the fact that nobody started cooking.
    expect(canTransitionFulfilment('new', 'ready')).toBe(false);
    expect(canTransitionFulfilment('accepted', 'served')).toBe(false);
  });

  it('rejects only from `new`', () => {
    expect(canTransitionFulfilment('new', 'rejected')).toBe(true);
    // Once accepted, the honest action is cancel, which carries a reason.
    expect(canTransitionFulfilment('accepted', 'rejected')).toBe(false);
    expect(canTransitionFulfilment('preparing', 'rejected')).toBe(false);
  });

  it('cancellation is possible until it is ready to serve', () => {
    expect(canTransitionFulfilment('new', 'cancelled')).toBe(true);
    expect(canTransitionFulfilment('accepted', 'cancelled')).toBe(true);
    expect(canTransitionFulfilment('preparing', 'cancelled')).toBe(true);
    // Food is plated; cancelling at this point is a refund conversation, not a tap.
    expect(canTransitionFulfilment('ready', 'cancelled')).toBe(false);
  });

  it('terminal states allow nothing further', () => {
    for (const terminal of ['completed', 'rejected', 'cancelled'] as const) {
      expect(isOpenForFulfilment(terminal)).toBe(false);
      for (const target of ['new', 'accepted', 'preparing', 'ready', 'served'] as const) {
        expect(canTransitionFulfilment(terminal, target), `${terminal} → ${target}`).toBe(false);
      }
    }
  });

  it('an unknown status never transitions anywhere', () => {
    // Defensive: a status from a future migration must fail closed.
    expect(canTransitionFulfilment('teleported' as never, 'ready')).toBe(false);
  });
});

describe('basket pricing', () => {
  it('prices a single line from the catalogue', () => {
    const result = priceBasket(order(), catalogue());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.lines).toHaveLength(1);
    expect(result.subtotalKobo).toBe(500_000);
    expect(result.totalKobo).toBe(500_000);
    expect(result.commissionableKobo).toBe(500_000);
  });

  it('multiplies by quantity', () => {
    const result = priceBasket(
      order({ lines: [{ itemId: 'item-1', quantity: 3 }] }),
      catalogue(),
    );
    expect(result.ok && result.totalKobo).toBe(1_500_000);
  });

  it('refuses an empty basket', () => {
    const result = priceBasket(order({ lines: [] }), catalogue());
    expect(result).toEqual({ ok: false, errors: ['An order needs at least one item.'] });
  });

  it('refuses more lines than a kitchen can reasonably receive at once', () => {
    const lines = Array.from({ length: MAX_LINES + 1 }, () => ({ itemId: 'item-1', quantity: 1 }));
    const result = priceBasket(order({ lines }), catalogue());
    expect(result.ok).toBe(false);
  });

  it('refuses an item that no longer exists', () => {
    const result = priceBasket(
      order({ lines: [{ itemId: 'item-deleted', quantity: 1 }] }),
      catalogue(),
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors[0]).toContain('no longer exists');
  });

  it('names the unavailable item rather than saying "error"', () => {
    const result = priceBasket(
      order(),
      catalogue({ items: [item({ isStockTracked: true, stockQty: 0 })] }),
    );
    expect(result.ok).toBe(false);
    // The guest needs to know which item, not just that something failed.
    expect(result.ok === false && result.errors[0]).toContain('Jollof Rice');
    expect(result.ok === false && result.errors[0]).toContain('out_of_stock');
  });

  it('reports every bad line at once, not one at a time', () => {
    const result = priceBasket(
      order({
        lines: [
          { itemId: 'item-1', quantity: 1 },
          { itemId: 'gone-a', quantity: 1 },
          { itemId: 'gone-b', quantity: 1 },
        ],
      }),
      catalogue(),
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.length).toBe(2);
  });

  it('refuses a basket when any line is bad, pricing none of it', () => {
    // A partial order would silently drop an item the guest expected.
    const result = priceBasket(
      order({
        lines: [
          { itemId: 'item-1', quantity: 1 },
          { itemId: 'item-1', quantity: 0 },
        ],
      }),
      catalogue(),
    );
    expect(result.ok).toBe(false);
  });

  it('stores the variant name in the snapshot', () => {
    const result = priceBasket(
      order({ lines: [{ itemId: 'item-1', variantId: 'v-full', quantity: 1 }] }),
      catalogue({
        variants: [
          { id: 'v-half', itemId: 'item-1', name: 'Half', priceDeltaKobo: 0, isDefault: true, sortOrder: 0 },
          { id: 'v-full', itemId: 'item-1', name: 'Full', priceDeltaKobo: 70_000, isDefault: false, sortOrder: 1 },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.lines[0]!.variantSnapshot).toEqual({ id: 'v-full', name: 'Full' });
    expect(result.lines[0]!.unitPriceKobo).toBe(570_000);
  });

  it('stores modifier names and deltas in the snapshot', () => {
    const result = priceBasket(
      order({ lines: [{ itemId: 'item-1', modifierIds: ['m-plantain'], quantity: 1 }] }),
      catalogue({
        modifierGroups: [
          { id: 'g-1', businessId: BUSINESS, name: 'Extras', minSelect: 0, maxSelect: 3, isRequired: false },
        ],
        modifiers: [
          { id: 'm-plantain', groupId: 'g-1', name: 'Extra plantain', priceDeltaKobo: 50_000, isActive: true },
        ],
        itemModifierGroupIds: { 'item-1': ['g-1'] },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // The record of what was sold, not a pointer that a later price change would alter.
    expect(result.lines[0]!.modifiersSnapshot).toEqual([
      { id: 'm-plantain', name: 'Extra plantain', priceDeltaKobo: 50_000 },
    ]);
    expect(result.lines[0]!.unitPriceKobo).toBe(550_000);
  });

  it('refuses a required modifier group that was skipped', () => {
    const result = priceBasket(
      order(),
      catalogue({
        modifierGroups: [
          { id: 'g-spice', businessId: BUSINESS, name: 'Spice', minSelect: 1, maxSelect: 1, isRequired: true },
        ],
        modifiers: [
          { id: 'm-hot', groupId: 'g-spice', name: 'Hot', priceDeltaKobo: 0, isActive: true },
        ],
        itemModifierGroupIds: { 'item-1': ['g-spice'] },
      }),
    );
    expect(result.ok).toBe(false);
  });

  it('a venue price override is used at that venue', () => {
    const result = priceBasket(
      order({ venueId: VENUE_BAR }),
      catalogue({
        overrides: [
          { venueId: VENUE_BAR, itemId: 'item-1', isAvailable: true, priceOverrideKobo: 600_000 },
        ],
      }),
    );
    expect(result.ok && result.totalKobo).toBe(600_000);
  });

  it('an item excluded from a venue cannot be ordered there', () => {
    const result = priceBasket(
      order({ venueId: VENUE_BAR }),
      catalogue({
        overrides: [
          { venueId: VENUE_BAR, itemId: 'item-1', isAvailable: false, priceOverrideKobo: null },
        ],
      }),
    );
    expect(result.ok).toBe(false);
  });

  it('an item in a hidden category cannot be ordered', () => {
    const result = priceBasket(
      order(),
      catalogue({ categoryStatusByItem: { 'item-1': 'hidden' } }),
    );
    expect(result.ok).toBe(false);
  });
});

describe('station tickets (FR-037)', () => {
  const line = (stationId: string | null, stationName: string): PricedLine => ({
    itemId: 'x',
    nameSnapshot: 'x',
    unitPriceKobo: 1000,
    qty: 1,
    lineTotalKobo: 1000,
    variantSnapshot: null,
    modifiersSnapshot: [],
    stationId,
    stationName,
    notes: '',
  });

  it('splits a mixed order into one ticket per station', () => {
    const tickets = buildTickets([line(KITCHEN, 'Kitchen'), line(BAR, 'Bar')]);
    expect(tickets).toEqual([
      { stationId: KITCHEN, stationName: 'Kitchen' },
      { stationId: BAR, stationName: 'Bar' },
    ]);
  });

  it('produces one ticket for several items on the same station', () => {
    const tickets = buildTickets([line(KITCHEN, 'Kitchen'), line(KITCHEN, 'Kitchen')]);
    expect(tickets).toHaveLength(1);
  });

  it('keeps an unassigned item visible rather than dropping it', () => {
    // A ticket that says "Unassigned" can be seen and fixed. A dropped order cannot.
    const tickets = buildTickets([line(null, '')]);
    expect(tickets).toEqual([{ stationId: null, stationName: 'Unassigned' }]);
  });

  it('an order with no lines produces no tickets', () => {
    expect(buildTickets([])).toEqual([]);
  });
});

describe('order reference', () => {
  it('formats a readable, sortable reference', () => {
    const reference = formatReference(42, new Date('2026-12-13T10:00:00.000Z'));
    expect(reference).toBe('ORD-261213-00042');
  });

  it('pads the sequence so sorting is stable', () => {
    const a = formatReference(9, new Date('2026-12-13T10:00:00.000Z'));
    const b = formatReference(10, new Date('2026-12-13T10:00:00.000Z'));
    expect(a < b).toBe(true);
  });
});


describe('reject/cancel reasons (FR-024)', () => {
  it('accepts a configured reason id and rejects a made-up one', () => {
    expect(isRejectCancelReason('out_of_stock')).toBe(true);
    expect(isRejectCancelReason('because')).toBe(false);
    expect(isRejectCancelReason('')).toBe(false);
  });

  it('every configured reason has a non-blank label', () => {
    for (const reason of REJECT_CANCEL_REASONS) {
      expect(reason.label.trim().length, reason.id).toBeGreaterThan(0);
    }
  });

  it('labels a stored id, and passes an unknown id through rather than blanking it', () => {
    expect(rejectCancelReasonLabel('other')).toBe('Other (describe below)');
    expect(rejectCancelReasonLabel('legacy_code')).toBe('legacy_code');
  });

  it('only refund or no_refund is a valid refund decision', () => {
    expect(isRefundDecision('refund')).toBe(true);
    expect(isRefundDecision('no_refund')).toBe(true);
    expect(isRefundDecision('maybe')).toBe(false);
    expect(isRefundDecision('')).toBe(false);
  });
});
