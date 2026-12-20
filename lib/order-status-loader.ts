/**
 * Customer order status loader (FR-063).
 *
 * Reads an order by its unguessable `status_token` **and** the tenant slug, so a token
 * from another business resolves to nothing. Returns only what the status page shows —
 * never the customer's phone, the price breakdown's internals, or another party's bill.
 */

import { getServiceClient } from './supabase';

export interface PublicOrderStatus {
  readonly reference: string;
  /** The token itself, only so the client can poll its own status (it already holds it in the URL). */
  readonly statusToken: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly fulfilmentStatus: string;
  readonly paymentStatus: string;
  readonly totalFormatted: string;
  readonly itemCount: number;
  readonly createdAt: string;
  /** Short human summary of what was ordered, e.g. "2x Jollof, 1x Suya". */
  readonly summary: readonly string[];
  readonly primaryColor: string;
  readonly secondaryColor: string;
}

/** Format kobo as naira without importing the UI money formatter. */
function formatNairaFromKobo(kobo: number): string {
  const naira = Math.floor(kobo / 100);
  const rest = kobo % 100;
  const grouped = String(naira).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `₦${grouped}.${String(rest).padStart(2, '0')}`;
}

/**
 * Load a public status view by `(businessSlug, statusToken)`.
 *
 * Returns null for a wrong token, a wrong business, or a missing order — all the same
 * answer so a probe cannot learn whether a token exists in another tenant.
 */
export async function loadPublicOrderStatus(
  slug: string,
  statusToken: string,
): Promise<PublicOrderStatus | null> {
  if (!/^[0-9a-f]{32}$/.test(statusToken)) return null;

  const supabase = getServiceClient();

  const { data: business } = await supabase
    .from('businesses')
    .select('id, name, slug, published_branding, branding')
    .eq('slug', slug)
    .maybeSingle<{
      id: string;
      name: string;
      slug: string;
      published_branding: Record<string, unknown> | null;
      branding: Record<string, unknown> | null;
    }>();

  if (!business) return null;

  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, fulfilment_status, payment_status, total_kobo, created_at')
    .eq('status_token', statusToken)
    .eq('business_id', business.id)
    .maybeSingle<{
      id: string;
      reference: string;
      fulfilment_status: string;
      payment_status: string;
      total_kobo: number;
      created_at: string;
    }>();

  if (!order) return null;

  const { data: items } = await supabase
    .from('order_items')
    .select('name_snapshot, qty')
    .eq('order_id', order.id)
    .returns<{ name_snapshot: string; qty: number }[]>();

  const branding = business.published_branding ?? business.branding ?? {};
  const colour = (key: string, fallback: string): string => {
    const value = branding[key];
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
  };

  return {
    reference: order.reference,
    statusToken,
    businessName: business.name,
    businessSlug: business.slug,
    fulfilmentStatus: order.fulfilment_status,
    paymentStatus: order.payment_status,
    totalFormatted: formatNairaFromKobo(order.total_kobo),
    itemCount: (items ?? []).reduce((sum, item) => sum + item.qty, 0),
    createdAt: order.created_at,
    summary: (items ?? []).map((item) => `${item.qty}x ${item.name_snapshot}`),
    primaryColor: colour('primaryColor', '#0f172a'),
    secondaryColor: colour('secondaryColor', '#334155'),
  };
}
