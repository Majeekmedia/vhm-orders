/**
 * Place an order (FR-014, FR-023, FR-025, FR-037).
 *
 * This is the single writer for `orders`. Everything it persists is derived either from
 * the catalogue or from a server-verified session — never from the request body, except
 * for ids and quantities.
 *
 * ## The four things it guarantees
 *
 *   1. **Prices come from the catalogue.** `priceBasket` computes every kobo. There is no
 *      field in the input a client could put a price into.
 *   2. **One order per idempotency key.** A double-tap on "Place order" returns the
 *      order that already exists rather than creating a second one.
 *   3. **The QR must belong to the business in the URL.** A token from another tenant's
 *      sticker is refused, not silently re-scoped.
 *   4. **Tickets are created for the stations that actually have items.** An order that
 *      lands on no board is an order nobody makes.
 *
 * ## Why this is not one Postgres transaction
 *
 * It should be, and that is a known gap. The Supabase client issues one HTTP request per
 * statement, so a failure between the order insert and the ticket inserts would leave an
 * order with no tickets. The mitigations here are: write the order first (so it is
 * visible and fixable), tolerate a ticket failure loudly, and record it. Making this a
 * single `plpgsql` function is the correct fix and is recorded as outstanding work rather
 * than pretended to be done.
 */

import { getServiceClient } from './supabase';
import { formatNaira } from './money';
import { isWellFormedQrToken } from './venues';
import {
  buildTickets,
  priceBasket,
  type OrderCatalogue,
  type PlaceOrderInput,
  type PricedLine,
} from './orders';
import type { CatalogueItem, CatalogueModifier, CatalogueModifierGroup, CatalogueVariant, VenueItemOverride } from './catalogue';

export interface PlaceOrderRequest {
  readonly businessSlug: string;
  readonly qrToken: string;
  readonly lines: readonly {
    readonly itemId: string;
    readonly variantId?: string | null;
    readonly modifierIds?: readonly string[];
    readonly quantity: number;
    readonly notes?: string;
  }[];
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly notes?: string;
  readonly idempotencyKey?: string | null;
}

export type PlaceOrderOutcome =
  | {
      readonly ok: true;
      /** True when this call found an existing order for the idempotency key. */
      readonly duplicate: boolean;
      readonly orderId: string;
      readonly reference: string;
      readonly totalKobo: number;
      readonly totalFormatted: string;
      readonly tickets: readonly { stationId: string | null; stationName: string }[];
    }
  | { readonly ok: false; readonly errors: readonly string[] };

export async function placeOrder(request: PlaceOrderRequest): Promise<PlaceOrderOutcome> {
  const supabase = getServiceClient();

  // ── Idempotency first ────────────────────────────────────────────────────
  // Checked before any pricing work, so a double-submit is cheap and cannot race into
  // creating a second order while the first is still being written.
  if (request.idempotencyKey) {
    const { data: existing } = await supabase
      .from('orders')
      .select('id, reference, total_kobo')
      .eq('idempotency_key', request.idempotencyKey)
      .maybeSingle<{ id: string; reference: string; total_kobo: number }>();

    if (existing) {
      return {
        ok: true,
        duplicate: true,
        orderId: existing.id,
        reference: existing.reference,
        totalKobo: existing.total_kobo,
        totalFormatted: formatNaira(existing.total_kobo),
        tickets: [],
      };
    }
  }

  // ── Resolve the scan ─────────────────────────────────────────────────────
  if (!isWellFormedQrToken(request.qrToken)) {
    return { ok: false, errors: ['That QR code is not valid.'] };
  }

  const { data: business } = await supabase
    .from('businesses')
    .select('id, status, service_fee_kobo')
    .eq('slug', request.businessSlug)
    .maybeSingle<{ id: string; status: string; service_fee_kobo: number }>();

  if (!business) return { ok: false, errors: ['This business does not exist.'] };
  if (business.status !== 'active') {
    return { ok: false, errors: ['This business is not accepting orders right now.'] };
  }

  /*
   * The token must belong to THIS business.
   *
   * A token is unique across the platform, so a scan of business A's sticker while on
   * business B's page would otherwise be accepted and scoped to B. Refusing it here
   * means a mis-scanned or forged token cannot place an order anywhere.
   */
  const { data: point } = await supabase
    .from('service_points')
    .select('id, status, venue_id, venues ( id, is_active )')
    .eq('qr_token', request.qrToken)
    .eq('business_id', business.id)
    .maybeSingle<{ id: string; status: string; venue_id: string; venues: { id: string; is_active: boolean } | null }>();

  if (!point) {
    return { ok: false, errors: ['That QR code does not belong to this business.'] };
  }

  // FR-016: an inactive point cannot take orders, however valid the token.
  if (point.status !== 'active' || point.venues?.is_active === false) {
    return {
      ok: false,
      errors: ['This table is not open for ordering yet. Please ask a member of staff.'],
    };
  }

  // ── Catalogue ────────────────────────────────────────────────────────────
  const catalogue = await loadOrderCatalogue(business.id, point.venue_id);
  if (!catalogue) return { ok: false, errors: ['The menu could not be loaded. Please try again.'] };

  // ── Find or open the session ─────────────────────────────────────────────
  // FR-017: a guest either joins the table's open session or the staff open a new one.
  // The partial unique index guarantees at most one open session per point.
  const { data: openSession } = await supabase
    .from('order_sessions')
    .select('id')
    .eq('service_point_id', point.id)
    .eq('status', 'open')
    .maybeSingle<{ id: string }>();

  let sessionId = openSession?.id ?? null;

  if (sessionId === null) {
    const { data: created, error: sessionError } = await supabase
      .from('order_sessions')
      .insert({
        business_id: business.id,
        venue_id: point.venue_id,
        service_point_id: point.id,
        status: 'open',
      })
      .select('id')
      .single<{ id: string }>();

    if (sessionError || !created) {
      console.error('[orders] session create failed', { code: sessionError?.code });
      return { ok: false, errors: ['Could not start the order. Please ask a member of staff.'] };
    }
    sessionId = created.id;
  }

  // ── Price ────────────────────────────────────────────────────────────────
  const input: PlaceOrderInput = {
    businessId: business.id,
    venueId: point.venue_id,
    servicePointId: point.id,
    orderSessionId: sessionId,
    channel: 'customer_qr',
    lines: request.lines,
    // Spread rather than assign, because `exactOptionalPropertyTypes` distinguishes
    // "absent" from "undefined" and the input type declares these as optional.
    ...(request.customerName !== undefined ? { customerName: request.customerName } : {}),
    ...(request.customerPhone !== undefined ? { customerPhone: request.customerPhone } : {}),
    ...(request.notes !== undefined ? { notes: request.notes } : {}),
    ...(request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : {}),
  };

  const priced = priceBasket(input, catalogue, {
    // Not yet configurable per venue; both default off until the client answers Q2.
    serviceChargeBps: 0,
    taxBps: 0,
    /*
     * The platform's flat fee, from the business's own configuration.
     *
     * Taken from the database rather than a constant so a negotiated rate is possible
     * without a deploy — and so the number the customer is shown is the number stored.
     */
    serviceFeeKobo: business.service_fee_kobo,
  });
  if (!priced.ok) return { ok: false, errors: priced.errors };

  // ── Write ────────────────────────────────────────────────────────────────
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .insert({
      business_id: business.id,
      venue_id: point.venue_id,
      service_point_id: point.id,
      order_session_id: sessionId,
      channel: 'customer_qr',
      fulfilment_status: 'new',
      payment_status: 'unpaid',
      customer_name: (request.customerName ?? '').slice(0, 120),
      customer_phone: request.customerPhone ?? null,
      notes: (request.notes ?? '').slice(0, 1000),
      subtotal_kobo: priced.subtotalKobo,
      discount_kobo: priced.discountKobo,
      total_kobo: priced.totalKobo,
      commissionable_kobo: priced.commissionableKobo,
      tax_kobo: priced.taxKobo,
      service_charge_kobo: priced.serviceChargeKobo,
      service_fee_kobo: priced.serviceFeeKobo,
      idempotency_key: request.idempotencyKey ?? null,
    })
    .select('id, reference, total_kobo')
    .single<{ id: string; reference: string; total_kobo: number }>();

  if (orderError || !order) {
    // A unique violation here means the idempotency key was used between our check and
    // this insert. That is the correct outcome of a double-submit: return the winner.
    if (orderError?.code === '23505' && request.idempotencyKey) {
      const { data: winner } = await supabase
        .from('orders')
        .select('id, reference, total_kobo')
        .eq('idempotency_key', request.idempotencyKey)
        .maybeSingle<{ id: string; reference: string; total_kobo: number }>();

      if (winner) {
        return {
          ok: true,
          duplicate: true,
          orderId: winner.id,
          reference: winner.reference,
          totalKobo: winner.total_kobo,
          totalFormatted: formatNaira(winner.total_kobo),
          tickets: [],
        };
      }
    }

    console.error('[orders] insert failed', { code: orderError?.code });
    return { ok: false, errors: ['Could not place the order. Please try again.'] };
  }

  // ── Lines ────────────────────────────────────────────────────────────────
  const { error: linesError } = await supabase.from('order_items').insert(
    priced.lines.map((line) => ({
      order_id: order.id,
      business_id: business.id,
      item_id: line.itemId,
      name_snapshot: line.nameSnapshot,
      unit_price_kobo: line.unitPriceKobo,
      qty: line.qty,
      line_total_kobo: line.lineTotalKobo,
      variant_snapshot: line.variantSnapshot,
      modifiers_snapshot: line.modifiersSnapshot,
      station_id: line.stationId,
      station_name_snapshot: line.stationName,
      notes: line.notes,
    })),
  );

  if (linesError) {
    console.error('[orders] line insert failed', { code: linesError.code, orderId: order.id });
    return {
      ok: false,
      errors: [
        'The order was created but its items could not be saved. Please quote reference ' +
          `${order.reference} to a member of staff.`,
      ],
    };
  }

  // ── Stock decrement (FR-048, FR-050) ─────────────────────────────────────
  // Best-effort and logged on failure. The order already exists; failing the whole
  // request now would tell the guest nothing succeeded when the kitchen can see it.
  await decrementStock(business.id, priced.lines);

  // ── Tickets (FR-037) ─────────────────────────────────────────────────────
  const tickets = buildTickets(priced.lines);

  if (tickets.length > 0) {
    const { error: ticketError } = await supabase.from('order_tickets').insert(
      tickets.map((ticket) => ({
        order_id: order.id,
        business_id: business.id,
        station_id: ticket.stationId,
        station_name: ticket.stationName,
        status: 'queued',
      })),
    );

    if (ticketError) {
      // Loud, because an order with no tickets does not appear on any board.
      console.error('[orders] TICKET INSERT FAILED — order will not appear on a board', {
        code: ticketError.code,
        orderId: order.id,
        reference: order.reference,
      });
    }
  }

  // ── Audit ────────────────────────────────────────────────────────────────
  const { error: eventError } = await supabase.from('order_status_events').insert({
    order_id: order.id,
    business_id: business.id,
    track: 'fulfilment',
    from_status: 'none',
    to_status: 'new',
    reason: 'order placed',
  });
  if (eventError) {
    console.error('[orders] status event failed', { code: eventError.code });
  }

  return {
    ok: true,
    duplicate: false,
    orderId: order.id,
    reference: order.reference,
    totalKobo: order.total_kobo,
    totalFormatted: formatNaira(order.total_kobo),
    tickets,
  };
}

/**
 * Reduce stock for tracked items.
 *
 * Read-then-write rather than a single atomic decrement, because the Supabase client
 * cannot issue `UPDATE ... SET qty = qty - n` with a floor. Two concurrent orders can
 * therefore both pass the check and oversell by the overlap. The correct fix is a
 * `plpgsql` function doing the update with a `WHERE stock_qty >= n` guard; recorded as
 * outstanding rather than hidden.
 */
async function decrementStock(businessId: string, lines: readonly PricedLine[]): Promise<void> {
  const supabase = getServiceClient();

  const quantities = new Map<string, number>();
  for (const line of lines) {
    quantities.set(line.itemId, (quantities.get(line.itemId) ?? 0) + line.qty);
  }

  for (const [itemId, qty] of quantities) {
    const { data: item } = await supabase
      .from('menu_items')
      .select('id, is_stock_tracked, stock_qty, low_stock_threshold, low_stock_alerted_at')
      .eq('id', itemId)
      .eq('business_id', businessId)
      .maybeSingle<{
        id: string;
        is_stock_tracked: boolean;
        stock_qty: number;
        low_stock_threshold: number;
        low_stock_alerted_at: string | null;
      }>();

    if (!item || !item.is_stock_tracked) continue;

    const next = Math.max(0, item.stock_qty - qty);

    const update: Record<string, unknown> = { stock_qty: next };
    if (
      next <= item.low_stock_threshold &&
      item.low_stock_threshold > 0 &&
      item.low_stock_alerted_at === null
    ) {
      update['low_stock_alerted_at'] = new Date().toISOString();
    }

    const { error } = await supabase
      .from('menu_items')
      .update(update)
      .eq('id', item.id)
      .eq('business_id', businessId);

    if (error) {
      console.error('[orders] stock decrement failed', { itemId, code: error.code });
      continue;
    }

    // The adjustment row is the audit trail. A sale is a stock movement like any other.
    const { error: auditError } = await supabase.from('stock_adjustments').insert({
      business_id: businessId,
      item_id: item.id,
      delta: -qty,
      reason: 'sale',
      note: 'Order placed by customer',
    });
    if (auditError) {
      console.error('[orders] stock adjustment record failed', { itemId, code: auditError.code });
    }
  }
}

/** Everything `priceBasket` needs, in one round of queries. */
async function loadOrderCatalogue(
  businessId: string,
  venueId: string,
): Promise<OrderCatalogue | null> {
  const supabase = getServiceClient();

  const [{ data: categoryRows }, { data: itemRows }, { data: overrideRows }] = await Promise.all([
    supabase
      .from('menu_categories')
      .select('id, status')
      .eq('business_id', businessId)
      .returns<{ id: string; status: 'active' | 'hidden' | 'archived' }[]>(),
    supabase
      .from('menu_items')
      .select(
        'id, business_id, category_id, name, base_price_kobo, status, is_stock_tracked, stock_qty, low_stock_threshold, station_id, stations ( name )',
      )
      .eq('business_id', businessId)
      .returns<
        {
          id: string;
          business_id: string;
          category_id: string;
          name: string;
          base_price_kobo: number;
          status: 'active' | 'hidden' | 'archived';
          is_stock_tracked: boolean;
          stock_qty: number;
          low_stock_threshold: number;
          station_id: string | null;
          stations: { name: string } | null;
        }[]
      >(),
    supabase
      .from('venue_items')
      .select('venue_id, item_id, is_available, price_override_kobo')
      .eq('venue_id', venueId)
      .returns<{ venue_id: string; item_id: string; is_available: boolean; price_override_kobo: number | null }[]>(),
  ]);

  if (!itemRows) return null;

  const itemIds = itemRows.map((row) => row.id);

  const [{ data: variantRows }, { data: groupRows }, { data: modifierRows }, { data: linkRows }] =
    await Promise.all([
      itemIds.length > 0
        ? supabase
            .from('menu_variants')
            .select('id, item_id, name, price_delta_kobo, is_default, sort_order')
            .in('item_id', itemIds)
            .returns<{ id: string; item_id: string; name: string; price_delta_kobo: number; is_default: boolean; sort_order: number }[]>()
        : Promise.resolve({ data: [] as never[] }),
      supabase
        .from('modifier_groups')
        .select('id, business_id, name, min_select, max_select, is_required')
        .eq('business_id', businessId)
        .returns<{ id: string; business_id: string; name: string; min_select: number; max_select: number; is_required: boolean }[]>(),
      supabase
        .from('modifiers')
        .select('id, group_id, name, price_delta_kobo, is_active, max_quantity')
        .returns<{ id: string; group_id: string; name: string; price_delta_kobo: number; is_active: boolean; max_quantity: number }[]>(),
      itemIds.length > 0
        ? supabase
            .from('item_modifier_groups')
            .select('item_id, group_id')
            .in('item_id', itemIds)
            .returns<{ item_id: string; group_id: string }[]>()
        : Promise.resolve({ data: [] as never[] }),
    ]);

  const items: (CatalogueItem & { stationId: string | null; stationName: string })[] = itemRows.map(
    (row) => ({
      id: row.id,
      businessId: row.business_id,
      categoryId: row.category_id,
      name: row.name,
      basePriceKobo: row.base_price_kobo,
      status: row.status,
      isStockTracked: row.is_stock_tracked,
      stockQty: row.stock_qty,
      lowStockThreshold: row.low_stock_threshold,
      stationId: row.station_id,
      stationName: row.stations?.name ?? '',
    }),
  );

  const variants: CatalogueVariant[] = (variantRows ?? []).map((row) => ({
    id: row.id,
    itemId: row.item_id,
    name: row.name,
    priceDeltaKobo: row.price_delta_kobo,
    isDefault: row.is_default,
    sortOrder: row.sort_order,
  }));

  const modifierGroups: CatalogueModifierGroup[] = (groupRows ?? []).map((row) => ({
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    minSelect: row.min_select,
    maxSelect: row.max_select,
    isRequired: row.is_required,
  }));

  const modifiers: CatalogueModifier[] = (modifierRows ?? []).map((row) => ({
    id: row.id,
    groupId: row.group_id,
    name: row.name,
    priceDeltaKobo: row.price_delta_kobo,
    isActive: row.is_active,
    maxQuantity: row.max_quantity,
  }));

  const itemModifierGroupIds: Record<string, string[]> = {};
  for (const row of linkRows ?? []) {
    (itemModifierGroupIds[row.item_id] ??= []).push(row.group_id);
  }

  const overrides: VenueItemOverride[] = (overrideRows ?? []).map((row) => ({
    venueId: row.venue_id,
    itemId: row.item_id,
    isAvailable: row.is_available,
    priceOverrideKobo: row.price_override_kobo,
  }));

  const categoryStatusByItem: Record<string, 'active' | 'hidden' | 'archived'> = {};
  const statusByCategory = new Map((categoryRows ?? []).map((row) => [row.id, row.status] as const));
  for (const row of itemRows) {
    categoryStatusByItem[row.id] = statusByCategory.get(row.category_id) ?? 'active';
  }

  return {
    items,
    variants,
    modifierGroups,
    modifiers,
    itemModifierGroupIds,
    overrides,
    categoryStatusByItem,
  };
}
