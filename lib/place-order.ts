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
import { generateGuestToken, generateStatusToken, isWellFormedGuestToken } from './sessions';
import { initializeTransaction, paystackReferenceForOrder } from './paystack';
import { shouldCloseSessionOnTouch } from './idle-close';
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
  /**
   * The QR token the guest scanned. Since 2026-12-24 this is the VENUE's token; a legacy
   * per-table sticker token still resolves (to its venue, with that table chosen).
   */
  readonly qrToken: string;
  /**
   * The table the guest named on the venue QR page (`?table=`), if the venue asks.
   *
   * Validated against the venue the token resolves to: an id from another venue is
   * refused, not silently accepted. Absent means a venue-level order - a court, a hotel
   * desk, or a venue where the prompt is switched off.
   */
  readonly servicePointId?: string | null;
  readonly lines: readonly {
    readonly itemId: string;
    readonly variantId?: string | null;
    readonly modifierIds?: readonly string[];
    /** How many of each extra, keyed by modifier id. */
    readonly quantities?: Readonly<Record<string, number>>;
    readonly quantity: number;
    readonly notes?: string;
  }[];
  readonly customerName?: string;
  readonly customerPhone?: string;
  /**
   * The signed-in customer's per-business `customers.id` (2026-12-24).
   *
   * Resolved on the SERVER from the session by the caller; a client never sends this.
   * Absent for a guest order, which is linked later only by the sign-up back-link or by
   * the account history itself.
   */
  readonly customerId?: string | null;
  readonly notes?: string;
  readonly idempotencyKey?: string | null;
  /**
   * Set to append to an existing bill at this table (FR-017).
   *
   * The token is what proves the caller was shown that bill. Absent means "new order",
   * which is the separate-party case.
   */
  readonly joinGuestToken?: string | null;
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
      /**
       * Proof that this guest opened (or joined) the bill (FR-017).
       *
       * Returned once so the guest's browser can hold it and later append to the same
       * bill. It is not stored in a cookie by the server, because the server does not know
       * which browser will come back.
       */
      readonly guestToken: string;
      /**
       * Token for the customer order status page (FR-063). Returned so the confirmation
       * screen can link to the status page; it is not proof for anything else.
       */
      readonly statusToken: string;
      /** True when these lines were appended to a bill that already existed. */
      readonly joined: boolean;
      /**
       * FR-027: when the guest chose to pay online, the URL to send them to (Paystack).
       * Absent for a cash order. The order is `pending_payment` until the webhook confirms.
       */
      readonly paymentUrl?: string;
      /** The order's payment status after placement: 'pending_payment' for online. */
      readonly paymentStatus?: string;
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
      .select('id, reference, total_kobo, guest_token, status_token')
      .eq('idempotency_key', request.idempotencyKey)
      .maybeSingle<{
        id: string;
        reference: string;
        total_kobo: number;
        guest_token: string | null;
        status_token: string | null;
      }>();

    if (existing) {
      return {
        ok: true,
        duplicate: true,
        orderId: existing.id,
        reference: existing.reference,
        totalKobo: existing.total_kobo,
        totalFormatted: formatNaira(existing.total_kobo),
        tickets: [],
        /*
         * The token is returned on a duplicate too. A double-tap must still give the
         * guest what a single tap would — including the ability to read their bill.
         */
        guestToken: existing.guest_token ?? '',
        statusToken: existing.status_token ?? '',
        joined: false,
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
   * Resolve the scanned token. It is the VENUE's token (client decision 2026-12-24);
   * a legacy per-table sticker still resolves to its venue, with that table named.
   *
   * The token must belong to THIS business. A token is unique across the platform, so a
   * scan of business A's sticker while on business B's page would otherwise be accepted
   * and scoped to B. Refusing it here means a mis-scanned or forged token cannot place
   * an order anywhere.
   */
  const { data: venueByToken } = await supabase
    .from('venues')
    .select('id, is_active, ask_table_on_scan')
    .eq('qr_token', request.qrToken)
    .eq('business_id', business.id)
    .maybeSingle<{ id: string; is_active: boolean; ask_table_on_scan: boolean }>();

  let venue: { id: string; is_active: boolean; ask_table_on_scan: boolean } | null =
    venueByToken ?? null;
  /** A legacy per-table sticker names its table; a venue QR names none. */
  let legacyPointId: string | null = null;

  if (!venue) {
    const { data: point } = await supabase
      .from('service_points')
      .select('id, venue_id, venues ( id, is_active, ask_table_on_scan )')
      .eq('qr_token', request.qrToken)
      .eq('business_id', business.id)
      .maybeSingle<{
        id: string;
        venue_id: string;
        venues: { id: string; is_active: boolean; ask_table_on_scan: boolean } | null;
      }>();

    if (point?.venues) {
      venue = point.venues;
      legacyPointId = point.id;
    }
  }

  if (!venue) {
    return { ok: false, errors: ['That QR code does not belong to this business.'] };
  }

  // FR-016: a closed venue cannot take orders, however valid the token.
  if (!venue.is_active) {
    return {
      ok: false,
      errors: ['This part of the business is closed right now.'],
    };
  }

  /*
   * The table the guest named. The venue's own open tables are the only ones accepted:
   * an id from another venue or another business must never be honoured, or a guest
   * could direct food to a stranger's table.
   */
  const askTableOnScan = venue.ask_table_on_scan !== false;
  const requestedTableId = legacyPointId ?? request.servicePointId ?? null;

  let servicePointId: string | null = null;
  if (requestedTableId !== null) {
    const { data: chosen } = await supabase
      .from('service_points')
      .select('id, status')
      .eq('id', requestedTableId)
      .eq('business_id', business.id)
      .eq('venue_id', venue.id)
      .maybeSingle<{ id: string; status: string }>();
    if (chosen) {
      if (chosen.status !== 'active') {
        return {
          ok: false,
          errors: ['This table is not open for ordering yet. Please ask a member of staff.'],
        };
      }
      servicePointId = chosen.id;
    }
    // An unknown/other-venue id is ignored: the order falls through to venue level.
  }

  if (askTableOnScan && servicePointId === null) {
    /*
     * The venue asked "which table?" and the guest did not give one. Refusing here keeps
     * the rule server-side: the dialog is a convenience, not the guard.
     */
    const { count } = await supabase
      .from('service_points')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', business.id)
      .eq('venue_id', venue.id)
      .eq('status', 'active');
    if ((count ?? 0) > 0) {
      return { ok: false, errors: ['Please tell us which table you are at so staff can bring your order.'] };
    }
  }

  // ── Catalogue ────────────────────────────────────────────────────────────
  const catalogue = await loadOrderCatalogue(business.id, venue.id);
  if (!catalogue) return { ok: false, errors: ['The menu could not be loaded. Please try again.'] };

  return writeOrder({
    supabase,
    business,
    businessSlug: request.businessSlug,
    servicePointId,
    venueId: venue.id,
    catalogue,
    lines: request.lines,
    channel: 'customer_qr',
    ...(request.customerName !== undefined ? { customerName: request.customerName } : {}),
    ...(request.customerPhone !== undefined ? { customerPhone: request.customerPhone } : {}),
    ...(request.customerId !== undefined && request.customerId !== null
      ? { customerId: request.customerId }
      : {}),
    ...(request.notes !== undefined ? { notes: request.notes } : {}),
    ...(request.idempotencyKey !== undefined ? { idempotencyKey: request.idempotencyKey } : {}),
    ...(request.joinGuestToken !== undefined ? { joinGuestToken: request.joinGuestToken } : {}),
  });
}

/**
 * A staff member takes an order on a guest's behalf (FR-023).
 *
 * ## Why this is a separate entry point and not a flag on `placeOrder`
 *
 * The two callers hold different proof, and the difference is the whole security model:
 *
 *   - A **guest** proves entitlement with a QR token — a physical thing on a table.
 *   - A **staff member** proves it with an authenticated console session and the
 *     `order.create.staff` permission, checked by the caller before this is reached.
 *
 * Folding them into one function would mean one code path deciding which kind of proof it
 * is looking at, and getting that wrong is how a guest would end up able to post orders to
 * any table. Two doors, one room behind them.
 *
 * ## What is shared
 *
 * Everything after the door: pricing, the service fee, the session, stock, tickets and the
 * audit trail all live in `writeOrder`. A waiter and a guest are charged identically for an
 * identical basket, because it is the same arithmetic.
 *
 * ## What staff may do that a guest may not
 *
 * Choose the table. A guest is pinned to the QR they scanned; a waiter types the table
 * number. That is `servicePointId` here, and it is validated to belong to this business
 * before anything is priced.
 */
export interface StaffOrderRequest {
  readonly businessId: string;
  readonly servicePointId: string;
  readonly lines: PlaceOrderRequest['lines'];
  readonly customerName?: string;
  readonly guestCount?: number;
  readonly notes?: string;
  readonly idempotencyKey?: string | null;
  /** The staff user taking the order, recorded on the order (FR-023). */
  readonly createdBy: string;
}

export async function placeStaffOrder(request: StaffOrderRequest): Promise<PlaceOrderOutcome> {
  const supabase = getServiceClient();

  /*
   * Scoped by business in the same query that fetches the point. A waiter at one business
   * passing another business's table id matches nothing, so cross-tenant ordering is not a
   * check that can be forgotten — it cannot resolve.
   */
  const { data: point } = await supabase
    .from('service_points')
    .select('id, status, venue_id, venues ( id, is_active )')
    .eq('id', request.servicePointId)
    .eq('business_id', request.businessId)
    .maybeSingle<{
      id: string;
      status: string;
      venue_id: string;
      venues: { id: string; is_active: boolean } | null;
    }>();

  if (!point) return { ok: false, errors: ['That table does not exist.'] };

  /*
   * FR-016 is about guests: an inactive QR must not take a self-service order, because the
   * guest has no way to ask anyone. A staff member *is* the someone to ask, and refusing
   * them would mean a table cannot be opened by the very person opening it. So the venue
   * being closed is still refused (the business is shut), but the point's own status is not
   * — taking an order is how staff activate a table in the first place.
   */
  if (point.venues?.is_active === false) {
    return { ok: false, errors: ['This venue is closed. Open it before taking orders.'] };
  }

  const { data: business } = await supabase
    .from('businesses')
    .select('id, status, service_fee_kobo')
    .eq('id', request.businessId)
    .maybeSingle<{ id: string; status: string; service_fee_kobo: number }>();

  if (!business) return { ok: false, errors: ['This business does not exist.'] };
  if (business.status !== 'active') {
    return { ok: false, errors: ['This business is not active.'] };
  }

  const catalogue = await loadOrderCatalogue(business.id, point.venue_id);
  if (!catalogue) return { ok: false, errors: ['The menu could not be loaded. Please try again.'] };

  /*
   * A guest count is folded into the notes rather than given its own column: nothing in
   * the ordering loop reads it, and a column nobody reads is a column that rots. If a
   * later milestone needs it for reporting, it can be promoted then.
   */
  const noteParts: string[] = [];
  if (request.guestCount !== undefined && request.guestCount > 0) {
    noteParts.push(`${request.guestCount} guest(s)`);
  }
  if (request.notes !== undefined && request.notes.trim() !== '') {
    noteParts.push(request.notes.trim());
  }

  return writeOrder({
    supabase,
    business,
    servicePointId: point.id,
    venueId: point.venue_id,
    catalogue,
    lines: request.lines,
    channel: 'staff',
    createdBy: request.createdBy,
    ...(request.customerName !== undefined && request.customerName !== ''
      ? { customerName: request.customerName }
      : {}),
    ...(noteParts.length > 0 ? { notes: noteParts.join(' · ') } : {}),
    ...(request.idempotencyKey !== undefined ? { idempotencyKey: request.idempotencyKey } : {}),
  });
}

/**
 * How many orders on this session are still in progress (new/accepted/preparing/ready).
 *
 * Used by the lazy idle-session check before reusing a session: a session with live
 * kitchen work must never be closed, however long the table has been quiet.
 */
async function countOpenOrdersForSession(sessionId: string): Promise<number> {
  const supabase = getServiceClient();
  const { count } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('order_session_id', sessionId)
    .in('fulfilment_status', ['new', 'accepted', 'preparing', 'ready']);
  return count ?? 0;
}

/**
 * Everything after "this is a valid order request": session, pricing, write, stock, audit.
 *
 * ## Why this is shared rather than duplicated per channel
 *
 * FR-023 (staff take an order) and FR-022 (a guest orders) must charge the same money for
 * the same basket. Two copies of this code would be two chances for the service fee, the
 * commission base or the stock decrement to drift apart — and the drift would be invisible
 * until a customer and a waiter disagreed about a bill. One implementation, so the only
 * difference between the channels is the `channel` column and the proof the caller holds.
 *
 * `business` carries the service-fee configuration, so both channels read the same number
 * from the same row.
 */
interface WriteOrderArgs {
  readonly supabase: ReturnType<typeof getServiceClient>;
  readonly business: { id: string; service_fee_kobo: number };
  /** Business slug, used to build the guest's return URL after Paystack. */
  readonly businessSlug?: string;
  /**
   * The table the guest named, or null for a venue-level order (a court, a hotel desk, or
   * a venue whose owner turned the table prompt off). A venue-level order has no session
   * and no shared bill to join.
   */
  readonly servicePointId: string | null;
  readonly venueId: string | null;
  readonly catalogue: OrderCatalogue;
  readonly lines: PlaceOrderRequest['lines'];
  readonly channel: 'customer_qr' | 'customer_link' | 'staff';
  readonly customerName?: string;
  readonly customerPhone?: string;
  /** Signed-in customer's per-business `customers.id`, resolved server-side. */
  readonly customerId?: string | null;
  readonly notes?: string;
  readonly idempotencyKey?: string | null;
  readonly joinGuestToken?: string | null;
  /** Set when a staff member takes the order, for the audit trail (FR-023). */
  readonly createdBy?: string | null;
}

async function writeOrder(args: WriteOrderArgs): Promise<PlaceOrderOutcome> {
  const {
    supabase,
    business,
    servicePointId,
    venueId,
    catalogue,
    lines: requestedLines,
    channel,
    customerName,
    customerPhone,
    customerId,
    notes,
    idempotencyKey,
    joinGuestToken,
    createdBy,
  } = args;

  // ── Find or open the session ─────────────────────────────────────────────
  /*
   * A venue-level order (no table chosen) gets NO session: a session is a table's bill,
   * and there is no table. The order still carries its venue, which is what staff need to
   * pick it up. When a table WAS chosen, the session behaviour is unchanged (FR-017).
   */
  let sessionId: string | null = null;

  if (servicePointId !== null) {
    // FR-017: a guest either joins the table's open session or the staff open a new one.
    // The partial unique index guarantees at most one open session per point.
    const { data: openSession } = await supabase
      .from('order_sessions')
      .select('id, last_activity_at')
      .eq('service_point_id', servicePointId)
      .eq('status', 'open')
      .maybeSingle<{ id: string; last_activity_at: string }>();

    /*
     * FR-019, lazily: if the open session is idle past the limit, close it first so the
     * guest's order opens a fresh session instead of joining an abandoned one. The daily
     * cron is the backstop; on Hobby a 15-minute cron is not permitted, so this keeps
     * tables turning over promptly. A session with live work (an open order) is NOT
     * closed — `shouldCloseSessionOnTouch` applies the same rule as the sweep.
     */
    sessionId = openSession?.id ?? null;

    if (openSession && sessionId !== null) {
      if (shouldCloseSessionOnTouch(
        {
          id: openSession.id,
          businessId: business.id,
          servicePointId,
          lastActivityAt: openSession.last_activity_at,
          // Reusing a session is only safe when it has no open order: an open order
          // means the kitchen still has work for this table, so it must not be closed.
          openOrderCount: await countOpenOrdersForSession(openSession.id),
        },
        new Date(),
      )) {
        await supabase
          .from('order_sessions')
          .update({
            status: 'closed',
            closed_at: new Date().toISOString(),
            closure_reason: 'abandoned',
          })
          .eq('id', openSession.id)
          .eq('status', 'open');
        sessionId = null;
      }
    }

    if (sessionId === null) {
      const { data: created, error: sessionError } = await supabase
        .from('order_sessions')
        .insert({
          business_id: business.id,
          venue_id: venueId,
          service_point_id: servicePointId,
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
  }

  // ── Price ────────────────────────────────────────────────────────────────
  const input: PlaceOrderInput = {
    businessId: business.id,
    venueId,
    servicePointId,
    orderSessionId: sessionId,
    channel,
    lines: requestedLines,
    // Spread rather than assign, because `exactOptionalPropertyTypes` distinguishes
    // "absent" from "undefined" and the input type declares these as optional.
    ...(customerName !== undefined ? { customerName } : {}),
    ...(customerPhone !== undefined ? { customerPhone } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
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

  /*
   * ── Join an existing bill (FR-017) ──────────────────────────────────────
   *
   * A guest who chose "Join this table's bill" holds a token for the order they were
   * shown. Appending to it means their items land on the same bill, which the table then
   * pays once.
   *
   * The token is required and is checked against this business. Without it, anyone who
   * walks past the table QR could append charges to another party's bill — the QR is on
   * the table, so possession of the QR proves only that you can see the table.
   */
  if (joinGuestToken) {
    if (!isWellFormedGuestToken(joinGuestToken)) {
      return { ok: false, errors: ['That bill is no longer open. Please start a new order.'] };
    }

    const { data: target } = await supabase
      .from('orders')
      .select('id, reference, subtotal_kobo, discount_kobo, total_kobo, commissionable_kobo, tax_kobo, service_charge_kobo, service_fee_kobo, payment_status, fulfilment_status, business_id, service_point_id, status_token')
      .eq('guest_token', joinGuestToken)
      .eq('business_id', business.id)
      .maybeSingle<{
        id: string;
        reference: string;
        subtotal_kobo: number;
        discount_kobo: number;
        total_kobo: number;
        commissionable_kobo: number;
        tax_kobo: number;
        service_charge_kobo: number;
        service_fee_kobo: number;
        payment_status: string;
        fulfilment_status: string;
        business_id: string;
        service_point_id: string | null;
        status_token: string | null;
      }>();

    /*
     * A bill that is paid, ready, served or cancelled is closed business — appending to it
     * would rewrite a settled or nearly-settled bill. Refused rather than allowed, because
     * the guest can simply start a fresh order.
     *
     * Also refused when the bill belongs to a *different* table. A guest who scanned Table 3
     * an hour ago still has that token in their browser; appending to it from Table 7 would
     * send the food to the wrong table and bill the wrong party.
     */
    const joinable =
      target !== null &&
      /* Client decision 2026-12-22: online orders start as pending_payment; a bill not yet
       * paid is still joinable. `unpaid` is kept for any legacy row. */
      (target.payment_status === 'unpaid' || target.payment_status === 'pending_payment') &&
      ['new', 'accepted', 'preparing'].includes(target.fulfilment_status) &&
      /*
       * Joining needs a real table on both sides. A venue-level order has no bill to
       * share, so two unrelated guests at a court must never end up on one another's tab.
       */
      servicePointId !== null &&
      target.service_point_id === servicePointId;

    if (!joinable) {
      return {
        ok: false,
        errors: ['That bill can no longer be added to. Please place a separate order.'],
      };
    }

    /*
     * A joined round writes no new *order*, so `orders.idempotency_key` does not protect it.
     * The key is stamped on the lines instead, and the unique index refuses the second
     * copy — which is the double-tap. On 23505 the first submission already landed, so the
     * honest answer is "added", not an error.
     */
    const joinKey = idempotencyKey ?? null;

    const { error: joinLinesError } = await supabase.from('order_items').insert(
      priced.lines.map((line) => ({
        order_id: target.id,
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
        idempotency_key: joinKey,
        /*
         * `Added by <name>` in the line notes is how a shared bill stays fair: the cashier
         * can see whose items are whose on one bill.
         */
        notes: customerName
          ? `Added by ${customerName}`.slice(0, 500)
          : line.notes,
      })),
    );

    if (joinLinesError) {
      /*
       * 23505 means this exact round is already on the bill. Report success with the bill's
       * current total, because the guest's intent has been fulfilled — the items are there.
       */
      if (joinLinesError.code === '23505' && joinKey !== null) {
        const { data: settled } = await supabase
          .from('orders')
          .select('total_kobo')
          .eq('id', target.id)
          .single<{ total_kobo: number }>();

        return {
          ok: true,
          duplicate: true,
          orderId: target.id,
          reference: target.reference,
          totalKobo: settled?.total_kobo ?? target.total_kobo,
          totalFormatted: formatNaira(settled?.total_kobo ?? target.total_kobo),
          tickets: [],
          guestToken: joinGuestToken,
          statusToken: target.status_token ?? '',
          joined: true,
        };
      }

      console.error('[orders] join line insert failed', { code: joinLinesError.code });
      return { ok: false, errors: ['Could not add to that bill. Please try again.'] };
    }

    /*
     * Stock must be reduced for a joined round exactly as for a fresh order (FR-048).
     * Missing this would make a join invisible to inventory: the kitchen would sell the
     * third portion of a tracked dish and the stock count would still say three.
     *
     * Best-effort, like the new-order path — the lines are already written, and failing now
     * would tell the guest nothing happened when the kitchen can see their items.
     */
    await decrementStock(business.id, priced.lines);

    /*
     * The payment audit trail. A join changes what is owed on a bill, so the history must
     * say so — otherwise the cashier sees a larger total with no explanation of where it
     * came from.
     */
    const { error: joinEventError } = await supabase.from('order_status_events').insert({
      order_id: target.id,
      business_id: business.id,
      track: 'fulfilment',
      from_status: target.fulfilment_status,
      to_status: target.fulfilment_status,
      reason: `lines added to shared bill (${priced.lines.length} line(s))`,
    });
    if (joinEventError) {
      console.error('[orders] join status event failed', { code: joinEventError.code });
    }

    /*
     * Recompute from the bill's full set of lines, so the stored total always equals what is
     * actually on it rather than an incremental guess that can drift.
     *
     * `discount_kobo` is preserved and subtracted. The previous version added tax, service
     * charge and fee to the raw subtotal and silently dropped any discount, which would have
     * overcharged a table that had one.
     */
    const { data: allLines } = await supabase
      .from('order_items')
      .select('line_total_kobo')
      .eq('order_id', target.id);

    const newSubtotal = (allLines ?? []).reduce((sum, row) => sum + row.line_total_kobo, 0);
    const newTotal = Math.max(
      0,
      newSubtotal +
        target.tax_kobo +
        target.service_charge_kobo +
        target.service_fee_kobo -
        target.discount_kobo,
    );

    const { data: updated } = await supabase
      .from('orders')
      .update({
        subtotal_kobo: newSubtotal,
        total_kobo: newTotal,
        // Commission is charged on goods only (D-note in `lib/money.ts`), never on tax or fees.
        commissionable_kobo: newSubtotal,
        is_shared_bill: true,
      })
      .eq('id', target.id)
      .select('id, reference, total_kobo')
      .single<{ id: string; reference: string; total_kobo: number }>();

    // A ticket per station for the newly added lines (FR-037). `order_tickets` has a unique
    // (order_id, station_id), so a station that already has a ticket is left alone.
    for (const ticket of buildTickets(priced.lines)) {
      const { error: ticketError } = await supabase.from('order_tickets').insert({
        order_id: target.id,
        business_id: business.id,
        station_id: ticket.stationId,
        station_name: ticket.stationName,
        status: 'queued',
      });
      // 23505 means this station already had a ticket for this order — expected on a join.
      if (ticketError && ticketError.code !== '23505') {
        console.error('[orders] join ticket insert failed', { code: ticketError.code });
      }
    }

    return {
      ok: true,
      duplicate: false,
      orderId: target.id,
      reference: target.reference,
      totalKobo: updated?.total_kobo ?? target.total_kobo,
      totalFormatted: formatNaira(updated?.total_kobo ?? target.total_kobo),
      tickets: buildTickets(priced.lines),
      guestToken: joinGuestToken ?? '',
      statusToken: target.status_token ?? '',
      joined: true,
    };
  }

  // ── Write ────────────────────────────────────────────────────────────────
  const guestToken = generateGuestToken();
  const statusToken = generateStatusToken();

  /*
   * Client decision 2026-12-22: **every order is paid online before it reaches the
   * kitchen.** There is no cash path — an order is created `pending_payment` with
   * method `online`, and the verified Paystack webhook is what moves it to `paid`.
   * Until then it is not kitchen work.
   */
  const initialPaymentStatus = 'pending_payment';
  const initialPaymentMethod = 'online';

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .insert({
      business_id: business.id,
      venue_id: venueId,
      service_point_id: servicePointId,
      order_session_id: sessionId,
      guest_token: guestToken,
      status_token: statusToken,
      channel,
      fulfilment_status: 'new',
      payment_status: initialPaymentStatus,
      payment_method: initialPaymentMethod,
      customer_name: (customerName ?? '').slice(0, 120),
      customer_phone: customerPhone ?? null,
      customer_id: customerId ?? null,
      notes: (notes ?? '').slice(0, 1000),
      subtotal_kobo: priced.subtotalKobo,
      discount_kobo: priced.discountKobo,
      total_kobo: priced.totalKobo,
      commissionable_kobo: priced.commissionableKobo,
      tax_kobo: priced.taxKobo,
      service_charge_kobo: priced.serviceChargeKobo,
      service_fee_kobo: priced.serviceFeeKobo,
      idempotency_key: idempotencyKey ?? null,
      created_by: createdBy ?? null,
    })
    .select('id, reference, total_kobo')
    .single<{ id: string; reference: string; total_kobo: number }>();

  if (orderError || !order) {
    // A unique violation here means the idempotency key was used between our check and
    // this insert. That is the correct outcome of a double-submit: return the winner.
    if (orderError?.code === '23505' && idempotencyKey) {
      const { data: winner } = await supabase
        .from('orders')
        .select('id, reference, total_kobo, status_token')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle<{ id: string; reference: string; total_kobo: number; status_token: string | null }>();

      if (winner) {
        return {
          ok: true,
          duplicate: true,
          orderId: winner.id,
          reference: winner.reference,
          totalKobo: winner.total_kobo,
          totalFormatted: formatNaira(winner.total_kobo),
          tickets: [],
          guestToken: '',
          statusToken: winner.status_token ?? '',
          joined: false,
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

  // ── Online payment (FR-027) ──────────────────────────────────────────────
  // Every order is paid online before the kitchen sees it (client decision
  // 2026-12-22). A payments row is created with a deterministic reference, then
  // Paystack is initialised. If initialisation fails the order still exists as
  // pending_payment and the guest can retry — no money has moved yet.
  let paymentUrl: string | undefined;
  {
    const reference = paystackReferenceForOrder(order.id);
    const { error: payError } = await supabase.from('payments').insert({
      business_id: business.id,
      order_id: order.id,
      provider: 'paystack',
      provider_ref: reference,
      amount_kobo: order.total_kobo,
      currency: 'NGN',
      status: 'pending',
    });
    if (payError && payError.code !== '23505') {
      console.error('[orders] payment row failed', { code: payError.code });
    }

    const initialized = await initializeTransaction({
      // Paystack requires an email; the guest may not have given one. A stable
      // placeholder on the platform domain keeps the transaction valid without
      // inventing a customer email.
      email: customerEmailOrPlaceholder(order.reference),
      amountKobo: order.total_kobo,
      reference,
      // After paying, send the guest back to their own order status page rather than the
      // marketing landing - they need to see the order was received and track it.
      callbackUrl: orderStatusUrl(args.businessSlug ?? '', statusToken),
      metadata: { orderId: order.id, reference: order.reference },
    });

    if (initialized.ok) {
      paymentUrl = initialized.authorizationUrl;
    } else {
      console.error('[orders] paystack init failed', { reason: initialized.error });
    }
  }

  return {
    ok: true,
    duplicate: false,
    orderId: order.id,
    reference: order.reference,
    totalKobo: order.total_kobo,
    totalFormatted: formatNaira(order.total_kobo),
    tickets,
    guestToken,
    statusToken,
    joined: false,
    paymentStatus: 'pending_payment',
    ...(paymentUrl !== undefined ? { paymentUrl } : {}),
  };
}

/** Paystack needs an email; use a stable placeholder when the guest did not give one. */
function customerEmailOrPlaceholder(reference: string): string {
  const domain = process.env['PLATFORM_BASE_DOMAIN'] ?? 'order.vhm.ng';
  return `guest+${reference.toLowerCase()}@${domain}`;
}

/**
 * Where Paystack returns the guest: their own order status page.
 *
 * The status page is public by the 128-bit status token (no account), so the guest
 * lands on "order received / being prepared" straight after paying instead of the
 * marketing homepage. The webhook remains the authority for confirming payment; this
 * URL is only the browser's return trip.
 */
function orderStatusUrl(slug: string, statusToken: string): string {
  const base = (process.env['PLATFORM_BASE_URL'] ?? `https://${process.env['PLATFORM_BASE_DOMAIN'] ?? 'order.vhm.ng'}`).replace(/\/+$/, '');
  if (slug === '') return `${base}/`;
  return `${base}/${slug}/order/${statusToken}`;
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
      .select('id, status, parent_id')
      .eq('business_id', businessId)
      .returns<{ id: string; status: 'active' | 'hidden' | 'archived'; parent_id: string | null }[]>(),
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

  /*
   * A category's effective status: its own, or its parent's when that parent is closed.
   * Hiding "Drinks" must close its "Alcoholic" child too, or a manager could close a
   * section and still take orders from it through the sub-category.
   */
  const ownStatusByCategory = new Map(
    (categoryRows ?? []).map((row) => [row.id, row.status] as const),
  );
  const parentIdByCategory = new Map(
    (categoryRows ?? []).map((row) => [row.id, row.parent_id] as const),
  );
  const effectiveCategoryStatus = (categoryId: string): 'active' | 'hidden' | 'archived' => {
    const own = ownStatusByCategory.get(categoryId) ?? 'active';
    if (own !== 'active') return own;
    const parentId = parentIdByCategory.get(categoryId) ?? null;
    if (parentId === null) return 'active';
    return ownStatusByCategory.get(parentId) ?? 'active';
  };

  const categoryStatusByItem: Record<string, 'active' | 'hidden' | 'archived'> = {};
  for (const row of itemRows) {
    categoryStatusByItem[row.id] = effectiveCategoryStatus(row.category_id);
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
