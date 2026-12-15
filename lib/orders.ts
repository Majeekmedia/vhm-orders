/**
 * Orders — state machine, placement, and station tickets (FR-015 – FR-026, FR-037).
 *
 * ## Two tracks, deliberately independent
 *
 * An order has a **fulfilment** track and a **payment** track, and they move separately:
 *
 *   cash at a table:   new → accepted → preparing → ready → served → completed
 *                      payment stays `unpaid` until the cashier records it
 *   online payment:    payment goes `unpaid` → `paid` *before* the kitchen accepts
 *
 * A single combined status cannot express either. That is why there are two enums and
 * two sets of transitions.
 *
 * ## Illegal transitions are refused, not clamped
 *
 * `preparing → new` is not a thing that happened; it is a bug or a hostile request.
 * Refusing it means the board cannot end up in a state the UI has no rendering for.
 *
 * ## Money is never taken from the request
 *
 * `placeOrder` is given item ids, variant ids, modifier ids and quantities. Every price
 * comes from the catalogue via `lib/catalogue.ts`. There is no field a client could put
 * a price into (FR-014).
 */

import {
  resolveAvailability,
  resolveLinePrice,
  computeCharges,
  type CatalogueItem,
  type CatalogueModifier,
  type CatalogueModifierGroup,
  type CatalogueVariant,
  type VenueItemOverride,
} from './catalogue';
import { buildOrderBreakdown } from './money';

export type FulfilmentStatus =
  | 'new'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export type PaymentStatus = 'unpaid' | 'pending_payment' | 'paid' | 'partially_refunded' | 'refunded';

/**
 * Legal fulfilment transitions.
 *
 * `rejected` is reachable only from `new` — once a kitchen has accepted an order, the
 * honest action is `cancelled`, which carries a reason and is visible in reports.
 * Conflating the two hides rejected orders inside cancellations.
 */
export const FULFILMENT_TRANSITIONS: Record<FulfilmentStatus, readonly FulfilmentStatus[]> = {
  new: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served'],
  served: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
};

export function canTransitionFulfilment(from: FulfilmentStatus, to: FulfilmentStatus): boolean {
  return FULFILMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * The configured reasons staff choose from when rejecting or cancelling (FR-024).
 *
 * A fixed list, shared by the board and the action, because the acceptance criterion
 * names "a reason from a configured list". It lives here rather than in the component
 * so the server action can reject an id that is not on it — a client could otherwise
 * post any string into the check-constraint column.
 *
 * Free text is optional and stored in the status event's reason, not here: the column
 * holds the chosen id so a report can group on it.
 */
export const REJECT_CANCEL_REASONS = [
  { id: 'out_of_stock', label: 'Out of stock' },
  { id: 'kitchen_closed', label: 'Kitchen / bar closed' },
  { id: 'item_unavailable', label: 'Item unavailable at this venue' },
  { id: 'guest_left', label: 'Guest left or changed their mind' },
  { id: 'duplicate_order', label: 'Duplicate or mistaken order' },
  { id: 'other', label: 'Other (describe below)' },
] as const;

export type RejectCancelReasonId = (typeof REJECT_CANCEL_REASONS)[number]['id'];

/** Is this a reason id the board is allowed to use? */
export function isRejectCancelReason(value: string): value is RejectCancelReasonId {
  return REJECT_CANCEL_REASONS.some((reason) => reason.id === value);
}

/**
 * The label for a stored reason id, for reports and the audit trail.
 *
 * An unknown id is shown as-is rather than blank: a value that got into the database by
 * another path should still be visible, not silently dropped.
 */
export function rejectCancelReasonLabel(id: string): string {
  return REJECT_CANCEL_REASONS.find((reason) => reason.id === id)?.label ?? id;
}

/** The refund decision a cancellation of a paid online order must make (FR-024). */
export type RefundDecision = 'refund' | 'no_refund';

export function isRefundDecision(value: string): value is RefundDecision {
  return value === 'refund' || value === 'no_refund';
}


/** Statuses a guest is still waiting on, used for the "live" list and idle detection. */
export const OPEN_FULFILMENT_STATUSES: readonly FulfilmentStatus[] = [
  'new',
  'accepted',
  'preparing',
  'ready',
];

export function isOpenForFulfilment(status: FulfilmentStatus): boolean {
  return OPEN_FULFILMENT_STATUSES.includes(status);
}

// ── Placement ─────────────────────────────────────────────────────────────

export interface OrderLineInput {
  readonly itemId: string;
  readonly variantId?: string | null;
  readonly modifierIds?: readonly string[];
  /** How many of each extra, keyed by modifier id. Absent means one each. */
  readonly quantities?: Readonly<Record<string, number>> | undefined;
  readonly quantity: number;
  readonly notes?: string;
}

export interface PlaceOrderInput {
  readonly businessId: string;
  readonly venueId: string | null;
  readonly servicePointId: string | null;
  readonly orderSessionId: string | null;
  readonly channel: 'customer_qr' | 'customer_link' | 'staff';
  readonly lines: readonly OrderLineInput[];
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly notes?: string;
  readonly idempotencyKey?: string | null;
}

export interface OrderCatalogue {
  readonly items: readonly CatalogueItem[];
  readonly variants: readonly CatalogueVariant[];
  readonly modifierGroups: readonly CatalogueModifierGroup[];
  readonly modifiers: readonly CatalogueModifier[];
  readonly itemModifierGroupIds: Readonly<Record<string, readonly string[]>>;
  readonly overrides: readonly VenueItemOverride[];
  /** item id → category status, so a closed category hides its items. */
  readonly categoryStatusByItem: Readonly<Record<string, 'active' | 'hidden' | 'archived'>>;
}

export interface PricedLine {
  readonly itemId: string;
  readonly nameSnapshot: string;
  readonly unitPriceKobo: number;
  readonly qty: number;
  readonly lineTotalKobo: number;
  readonly variantSnapshot: { id: string; name: string } | null;
  readonly modifiersSnapshot: { id: string; name: string; priceDeltaKobo: number }[];
  readonly stationId: string | null;
  readonly stationName: string;
  readonly notes: string;
}

export type PlacementResult =
  | {
      readonly ok: true;
      readonly lines: readonly PricedLine[];
      readonly subtotalKobo: number;
      readonly discountKobo: number;
      readonly taxKobo: number;
      readonly serviceChargeKobo: number;
      /** The platform's own fee — a visible line, never folded into prices (FR-025). */
      readonly serviceFeeKobo: number;
      readonly totalKobo: number;
      readonly commissionableKobo: number;
      /** One entry per station that has at least one line. */
      readonly tickets: readonly { stationId: string | null; stationName: string }[];
    }
  | { readonly ok: false; readonly errors: readonly string[] };

export const MAX_LINES = 50;

/**
 * Business-level charges applied to every order.
 *
 * Separate from the catalogue because these are policy, not products: changing the
 * platform fee must not require touching a single menu item.
 */
export interface ChargeConfig {
  /** Basis points. 0 when the business does not charge service. */
  readonly serviceChargeBps: number;
  /** Basis points. 0 when VAT does not apply (Open question Q2). */
  readonly taxBps: number;
  /**
   * Flat platform fee in kobo, charged to the payer.
   *
   * Defaults to the business's configured `service_fee_kobo` (₦50). It is
   * deliberately **not** commissionable and **not** folded into item prices — FR-025
   * requires it as its own labelled line on both the cart and the receipt.
   */
  readonly serviceFeeKobo: number;
}

export const ZERO_CHARGES: ChargeConfig = {
  serviceChargeBps: 0,
  taxBps: 0,
  serviceFeeKobo: 0,
};

/**
 * Price and validate a whole basket, from the catalogue only.
 *
 * ## Why every line is validated before any is priced
 *
 * If line 3 is unavailable, the guest should be told "the Coke is sold out" — not have
 * lines 1 and 2 priced and then be refused. Returning all errors at once is also what
 * lets the cart mark each bad line instead of one at a time.
 */
export function priceBasket(
  input: PlaceOrderInput,
  catalogue: OrderCatalogue,
  charges: ChargeConfig = ZERO_CHARGES,
): PlacementResult {
  const errors: string[] = [];

  if (input.lines.length === 0) {
    return { ok: false, errors: ['An order needs at least one item.'] };
  }
  if (input.lines.length > MAX_LINES) {
    return { ok: false, errors: [`An order cannot contain more than ${MAX_LINES} lines.`] };
  }

  const itemById = new Map(catalogue.items.map((item) => [item.id, item]));

  const lines: PricedLine[] = [];

  for (const line of input.lines) {
    const item = itemById.get(line.itemId);
    if (!item) {
      errors.push('An item in the basket no longer exists.');
      continue;
    }

    const availability = resolveAvailability(item, {
      venueId: input.venueId,
      overrides: catalogue.overrides,
      categoryStatus: catalogue.categoryStatusByItem[item.id],
    });

    if (!availability.available) {
      // Name the item: "Sold out" alone leaves the guest hunting the cart.
      errors.push(`${item.name} is not available right now (${availability.reason}).`);
      continue;
    }

    const priced = resolveLinePrice(
      {
        itemId: line.itemId,
        variantId: line.variantId ?? null,
        modifierIds: line.modifierIds ?? [],
        modifierQuantities: line.quantities ?? {},
        quantity: line.quantity,
      },
      catalogue,
      () => availability,
    );

    if (!priced.ok) {
      errors.push(`${item.name} could not be added (${priced.reason}).`);
      continue;
    }

    const variant = priced.variantId
      ? catalogue.variants.find((candidate) => candidate.id === priced.variantId)
      : null;

    const modifierSnapshots = priced.modifierIds
      .map((id) => catalogue.modifiers.find((modifier) => modifier.id === id))
      .filter((modifier): modifier is CatalogueModifier => modifier !== undefined)
      .map((modifier) => ({
        id: modifier.id,
        name: modifier.name,
        priceDeltaKobo: modifier.priceDeltaKobo,
      }));

    /*
     * Station comes from the item, which is the source of truth for routing (FR-037).
     * The snapshot of its *name* is stored on the line so a ticket printed after the
     * station was renamed still says where it went.
     */
    lines.push({
      itemId: item.id,
      nameSnapshot: item.name,
      unitPriceKobo: priced.unitPriceKobo,
      qty: priced.quantity,
      lineTotalKobo: priced.lineTotalKobo,
      variantSnapshot: variant ? { id: variant.id, name: variant.name } : null,
      modifiersSnapshot: modifierSnapshots,
      stationId: (item as { stationId?: string | null }).stationId ?? null,
      stationName: (item as { stationName?: string }).stationName ?? '',
      notes: (line.notes ?? '').slice(0, 500),
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  const subtotal = lines.reduce((sum, line) => sum + line.lineTotalKobo, 0);

  /*
   * Tax and service charge are business configuration, not catalogue state. They are
   * computed here with the platform fee so the customer sees one consistent breakdown:
   *
   *   goods  − discount  = net
   *   net    + service charge + tax   (both percentage-based, on the net)
   *          + platform service fee   (flat, and NOT commissionable)
   *          = total
   *
   * The order of operations is fixed by FR-025 and stated in `computeCharges`: the
   * service charge applies to the discounted subtotal, and tax applies to subtotal plus
   * service charge. Doing it in another order changes what the customer pays.
   */
  const base = computeCharges({
    subtotalKobo: subtotal,
    serviceChargeBps: charges.serviceChargeBps,
    taxBps: charges.taxBps,
  });

  const breakdown = buildOrderBreakdown({
    subtotalKobo: base.subtotalKobo,
    discountKobo: base.discountKobo,
    taxKobo: base.taxKobo,
    serviceChargeKobo: base.serviceChargeKobo,
    serviceFeeKobo: charges.serviceFeeKobo,
  });

  const tickets = buildTickets(lines);

  return {
    ok: true,
    lines,
    subtotalKobo: breakdown.subtotalKobo,
    discountKobo: breakdown.discountKobo,
    taxKobo: breakdown.taxKobo,
    serviceChargeKobo: breakdown.serviceChargeKobo,
    serviceFeeKobo: breakdown.serviceFeeKobo,
    totalKobo: breakdown.totalKobo,
    // Commission is on goods only — never on tax, service charge or the platform fee.
    commissionableKobo: breakdown.commissionableKobo,
    tickets,
  };
}

/**
 * One ticket per station that has items (FR-037).
 *
 * Items with no station land on a single `null` ticket rather than being dropped — an
 * order that vanishes from every board is worse than one that appears unassigned, where
 * somebody can see it and fix the menu.
 */
export function buildTickets(
  lines: readonly PricedLine[],
): { stationId: string | null; stationName: string }[] {
  const seen = new Map<string | null, string>();

  for (const line of lines) {
    const key = line.stationId;
    if (!seen.has(key)) {
      seen.set(key, line.stationName === '' ? 'Unassigned' : line.stationName);
    }
  }

  return [...seen.entries()].map(([stationId, stationName]) => ({ stationId, stationName }));
}

/**
 * A reference a human can read out loud.
 *
 * The database default generates one, but this is exposed so tests and the UI can
 * predict the shape. Not a secret and not a capability — `reference` is safe to show.
 */
export function formatReference(sequence: number, at: Date = new Date()): string {
  const yy = String(at.getUTCFullYear()).slice(2);
  const mm = String(at.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(at.getUTCDate()).padStart(2, '0');
  return `ORD-${yy}${mm}${dd}-${String(sequence).padStart(5, '0')}`;
}
