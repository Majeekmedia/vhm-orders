/**
 * Customer account persistence (server-only).
 *
 * One Supabase auth user per customer email (global); one `customers` row per business
 * they have ordered from. This module is the single place that reads or writes the
 * link between the two, so the signup page, the order path and the dashboard cannot
 * disagree about which row belongs to whom.
 *
 * Every function takes the signed-in user id explicitly; the caller resolves that from
 * the verified session (`getSignedInUser`), never from a form field.
 */

import { getServiceClient } from './supabase';
import { normaliseName, normalisePhone } from './customer-auth';

export interface CustomerRecord {
  readonly id: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  /** When this per-business customer record was first created (the "since" date). */
  readonly createdAt: string | null;
}

/**
 * Is this auth user a customer-account holder (has at least one `customers` row)?
 *
 * Used to tell a customer door apart from the staff door without reading a role.
 */
export async function isCustomerUser(userId: string): Promise<boolean> {
  const { data, error } = await getServiceClient()
    .from('customers')
    .select('id')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (error) return false;
  return data !== null;
}

/**
 * Create or update the `customers` row for one (business, user) pair.
 *
 * Called on sign-up for the first business they reply from? No - a sign-up creates the
 * account; the row is created the first time they place an order (or link an
 * existing order) at a business. This keeps "history only from businesses they
 * ordered at" true by construction: a customer row exists only when an order does.
 */
export async function upsertCustomerForBusiness(args: {
  readonly userId: string;
  readonly businessId: string;
  readonly name: string;
  readonly phone: string;
  readonly email: string;
}): Promise<CustomerRecord | null> {
  const supabase = getServiceClient();
  const name = normaliseName(args.name).slice(0, 120);
  const phone = normalisePhone(args.phone).slice(0, 40);
  const email = args.email.trim().toLowerCase();

  const { data: existing, error: lookupError } = await supabase
    .from('customers')
    .select('id')
    .eq('business_id', args.businessId)
    .eq('user_id', args.userId)
    .maybeSingle<{ id: string }>();

  if (lookupError) {
    console.error('[customer] lookup failed', { code: lookupError.code });
    return null;
  }

  if (existing) {
    const { data: updated, error: updateError } = await supabase
      .from('customers')
      .update({ name, phone, email })
      .eq('id', existing.id)
      .select('id, business_id, name, phone, email')
      .maybeSingle<{ id: string; business_id: string; name: string; phone: string | null; email: string | null }>();
    if (updateError || !updated) return null;
    return {
      id: updated.id,
      businessId: updated.business_id,
      businessName: '',
      businessSlug: '',
      name: updated.name,
      phone: updated.phone,
      email: updated.email,
      createdAt: null,
    };
  }

  const { data: created, error: insertError } = await supabase
    .from('customers')
    .insert({ business_id: args.businessId, user_id: args.userId, name, phone, email })
    .select('id, business_id, name, phone, email')
    .maybeSingle<{ id: string; business_id: string; name: string; phone: string | null; email: string | null }>();

  if (insertError) {
    console.error('[customer] insert failed', { code: insertError.code });
    return null;
  }
  if (!created) return null;

  return {
    id: created.id,
    businessId: created.business_id,
    businessName: '',
    businessSlug: '',
    name: created.name,
    phone: created.phone,
    email: created.email,
    createdAt: null,
  };
}

/** Every business this customer has a record at, newest first. */
export async function listCustomerRecords(userId: string): Promise<CustomerRecord[]> {
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('customers')
    .select('id, business_id, name, phone, email, created_at, businesses ( name, slug )')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .returns<
      {
        id: string;
        business_id: string;
        name: string;
        phone: string | null;
        email: string | null;
        created_at: string;
        businesses: { name: string; slug: string } | null;
      }[]
    >();

  if (error) {
    console.error('[customer] list failed', { code: error.code });
    return [];
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    businessId: row.business_id,
    businessName: row.businesses?.name ?? '',
    businessSlug: row.businesses?.slug ?? '',
    name: row.name,
    phone: row.phone,
    email: row.email,
    createdAt: row.created_at ?? null,
  }));
}

export interface CustomerOrderRow {
  readonly id: string;
  readonly reference: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly venueName: string | null;
  readonly totalKobo: number;
  readonly fulfilmentStatus: string;
  readonly paymentStatus: string;
  readonly statusToken: string | null;
  readonly createdAt: string;
}

/**
 * Orders linked to this customer's `customers` rows.
 *
 * Only those rows: `orders.customer_id` is set when a signed-in customer places an
 * order, and by `claimOrderForCustomer` for one guest order the customer proves they
 * hold (status token). Guests who never signed up are not listed here.
 */
export async function listCustomerOrders(userId: string): Promise<CustomerOrderRow[]> {
  const supabase = getServiceClient();
  const records = await listCustomerRecords(userId);
  const ids = records.map((r) => r.id);
  const businessById = new Map(records.map((r) => [r.businessId, r]));

  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('orders')
    .select(
      'id, reference, business_id, venue_id, total_kobo, fulfilment_status, payment_status, status_token, created_at, venues ( name )',
    )
    .in('customer_id', ids)
    .order('created_at', { ascending: false })
    .limit(200)
    .returns<
      {
        id: string;
        reference: string;
        business_id: string;
        venue_id: string | null;
        total_kobo: number;
        fulfilment_status: string;
        payment_status: string;
        status_token: string | null;
        created_at: string;
        venues: { name: string } | null;
      }[]
    >();

  if (error) {
    console.error('[customer] orders failed', { code: error.code });
    return [];
  }

  return (data ?? []).map((row) => {
    const record = businessById.get(row.business_id);
    return {
      id: row.id,
      reference: row.reference,
      businessId: row.business_id,
      businessName: record?.businessName ?? '',
      businessSlug: record?.businessSlug ?? '',
      venueName: row.venues?.name ?? null,
      totalKobo: row.total_kobo,
      fulfilmentStatus: row.fulfilment_status,
      paymentStatus: row.payment_status,
      statusToken: row.status_token,
      createdAt: row.created_at,
    };
  });
}

export interface CustomerOrderItem {
  readonly name: string;
  readonly qty: number;
  readonly unitPriceKobo: number;
  readonly variantName: string | null;
  readonly modifierNames: readonly string[];
  readonly notes: string | null;
}

export interface CustomerOrderDetail {
  readonly id: string;
  readonly reference: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly venueName: string | null;
  readonly fulfilmentStatus: string;
  readonly paymentStatus: string;
  readonly paymentMethod: string | null;
  readonly statusToken: string | null;
  readonly createdAt: string;
  readonly subtotalKobo: number;
  readonly discountKobo: number;
  readonly taxKobo: number;
  readonly serviceChargeKobo: number;
  readonly serviceFeeKobo: number;
  readonly totalKobo: number;
  readonly notes: string;
  readonly items: readonly CustomerOrderItem[];
  /** The venue's QR token, to offer "order more" from the same menu. */
  readonly venueQrToken: string | null;
  readonly servicePointLabel: string | null;
  /** The table/room/court the order was for, so "order more" can pre-select it. */
  readonly servicePointId: string | null;
}

/**
 * One order, ONLY when it belongs to this signed-in customer.
 *
 * Unlike the public status page (which proves access with the unguessable status token
 * in the URL), the account detail page is opened by an internal row id, so the check
 * is ownership: the order's `customer_id` must be one of this user's `customers`
 * rows. Anything else - another customer's order, a guest order with no customer, a
 * random uuid - returns null, and the page 404s the same way for all of them.
 */
export async function loadCustomerOrder(
  userId: string,
  orderId: string,
): Promise<CustomerOrderDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;

  const supabase = getServiceClient();
  const records = await listCustomerRecords(userId);
  const ids = records.map((r) => r.id);
  if (ids.length === 0) return null;
  const recordByBusiness = new Map(records.map((r) => [r.businessId, r]));

  const { data: order, error } = await supabase
    .from('orders')
    .select(
      'id, reference, business_id, venue_id, customer_id, fulfilment_status, payment_status, payment_method, status_token, created_at, subtotal_kobo, discount_kobo, tax_kobo, service_charge_kobo, service_fee_kobo, total_kobo, notes, service_point_id, venues ( name, qr_token ), service_points ( label )',
    )
    .eq('id', orderId)
    .in('customer_id', ids)
    .maybeSingle<{
      id: string;
      reference: string;
      business_id: string;
      venue_id: string | null;
      customer_id: string | null;
      fulfilment_status: string;
      payment_status: string;
      payment_method: string | null;
      status_token: string | null;
      created_at: string;
      subtotal_kobo: number;
      discount_kobo: number;
      tax_kobo: number;
      service_charge_kobo: number;
      service_fee_kobo: number;
      total_kobo: number;
      notes: string;
      service_point_id: string | null;
      venues: { name: string; qr_token: string | null } | null;
      service_points: { label: string } | null;
    }>();

  if (error) {
    console.error('[customer] order detail failed', { code: error.code });
    return null;
  }
  if (!order) return null;

  const { data: items, error: itemsError } = await supabase
    .from('order_items')
    .select('name_snapshot, qty, unit_price_kobo, variant_snapshot, modifiers_snapshot, notes')
    .eq('order_id', order.id)
    .returns<
      {
        name_snapshot: string;
        qty: number;
        unit_price_kobo: number;
        variant_snapshot: { name?: string } | null;
        modifiers_snapshot: { name?: string }[] | null;
        notes: string | null;
      }[]
    >();

  if (itemsError) {
    console.error('[customer] order items failed', { code: itemsError.code });
  }

  const record = recordByBusiness.get(order.business_id);

  return {
    id: order.id,
    reference: order.reference,
    businessId: order.business_id,
    businessName: record?.businessName ?? '',
    businessSlug: record?.businessSlug ?? '',
    venueName: order.venues?.name ?? null,
    fulfilmentStatus: order.fulfilment_status,
    paymentStatus: order.payment_status,
    paymentMethod: order.payment_method,
    statusToken: order.status_token,
    createdAt: order.created_at,
    subtotalKobo: order.subtotal_kobo,
    discountKobo: order.discount_kobo,
    taxKobo: order.tax_kobo,
    serviceChargeKobo: order.service_charge_kobo,
    serviceFeeKobo: order.service_fee_kobo,
    totalKobo: order.total_kobo,
    notes: order.notes,
    items: (items ?? []).map((item) => ({
      name: item.name_snapshot,
      qty: item.qty,
      unitPriceKobo: item.unit_price_kobo,
      variantName: item.variant_snapshot?.name ?? null,
      modifierNames: (item.modifiers_snapshot ?? [])
        .map((modifier) => modifier.name)
        .filter((name): name is string => typeof name === 'string'),
      notes: item.notes,
    })),
    venueQrToken: order.venues?.qr_token ?? null,
    servicePointLabel: order.service_points?.label ?? null,
    servicePointId: order.service_point_id,
  };
}

/**
 * Claim a guest order for a newly signed-up customer by matching a status token they
 * hold in their browser (AC-3).
 *
 * The token is the proof the guest actually placed/sees this order; the order's
 * customer email (or the address typed at checkout, when it matches the account email)
 * ties it to this account. The row is updated to point at the customer's `customers`
 * row for that order's business, creating that row if it does not exist yet.
 */
export async function claimOrderForCustomer(args: {
  readonly userId: string;
  readonly email: string;
  readonly statusToken: string;
  /** The name given at signup (falls back to the order's or email if absent). */
  readonly signupName?: string | undefined;
  /** The phone given at signup (falls back to the order's if absent). */
  readonly signupPhone?: string | undefined;
}): Promise<{ readonly claimed: boolean; readonly reference?: string }> {
  const supabase = getServiceClient();
  const token = args.statusToken.trim();
  if (!/^[0-9a-f]{32}$/i.test(token)) return { claimed: false };

  const { data: order, error } = await supabase
    .from('orders')
    .select('id, reference, business_id, customer_id, customer_name, customer_phone')
    .eq('status_token', token)
    .maybeSingle<{
      id: string;
      reference: string;
      business_id: string;
      customer_id: string | null;
      customer_name: string;
      customer_phone: string | null;
    }>();

  if (error || !order) return { claimed: false };

  // Already linked to some customer row - only claim if it is this user's own (the
  // caller's dashboard already reports that case); otherwise refuse to steal it.
  if (order.customer_id !== null) {
    const { data: existing } = await supabase
      .from('customers')
      .select('id')
      .eq('id', order.customer_id)
      .eq('user_id', args.userId)
      .maybeSingle<{ id: string }>();
    return { claimed: existing !== null, ...(existing ? { reference: order.reference } : {}) };
  }

  const record = await upsertCustomerForBusiness({
    userId: args.userId,
    businessId: order.business_id,
    // Prefer the details the person just gave at signup - the guest order may have no
    // name or phone at all, and overwriting the account with its email would blank
    // the name the customer can see on their own dashboard.
    name: args.signupName?.trim() || order.customer_name || args.email,
    phone: args.signupPhone?.trim() || order.customer_phone || '',
    email: args.email,
  });
  if (!record) return { claimed: false };

  const { error: linkError } = await supabase
    .from('orders')
    .update({ customer_id: record.id })
    .eq('id', order.id)
    .is('customer_id', null);
  if (linkError) return { claimed: false };

  return { claimed: true, reference: order.reference };
}
