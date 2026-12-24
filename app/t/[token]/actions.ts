'use server';

/**
 * Customer ordering actions (FR-014, FR-023, FR-025).
 *
 * Two rules this file exists to enforce:
 *
 *   1. **No price crosses this boundary.** The action receives item ids, variant ids,
 *      modifier ids and quantities. `lib/place-order.ts` computes every kobo from the
 *      catalogue. There is nothing here to tamper with.
 *   2. **No business id crosses this boundary either.** The slug comes from the URL the
 *      customer is on, and the token from the QR. Both are resolved server-side.
 */

import { revalidatePath } from 'next/cache';
import { placeOrder, type PlaceOrderOutcome } from '@/lib/place-order';
import { getSignedInUser } from '@/lib/auth';
import { getServiceClient } from '@/lib/supabase';
import { upsertCustomerForBusiness, listCustomerRecords } from '@/lib/customer-accounts';
import { initialCheckoutState } from './state';

export interface CheckoutState {
  readonly status: 'idle' | 'placed' | 'error';
  readonly message: string | null;
  readonly errors: readonly string[];
  readonly reference: string | null;
  /** FR-063: token for the order status page, so the confirmation can link to it. */
  readonly statusToken: string | null;
  readonly totalFormatted: string | null;
  /**
   * Proof that this browser opened the bill (FR-017).
   *
   * Handed back so the component can keep it in `sessionStorage`. It is the only thing
   * that later permits appending to the same bill, so it must never be rendered into the
   * page markup or put in the URL.
   */
  readonly guestToken: string | null;
  /** True when the items were added to an existing bill rather than a new one. */
  readonly joined: boolean;
  /** FR-027: Paystack URL when the guest chose to pay online. */
  readonly paymentUrl?: string | null;
}

/* `initialCheckoutState` lives in ./state.ts - a `'use server'` module may only
 * export async functions, so the const cannot be exported from here (a client
 * importing it would receive a function reference, not the value). */

interface CartLinePayload {
  readonly itemId: string;
  readonly variantId?: string | null;
  readonly modifierIds?: readonly string[];
  /** How many of each extra, keyed by modifier id. Absent means one each. */
  readonly quantities?: Readonly<Record<string, number>>;
  readonly quantity: number;
  readonly notes?: string;
}

/**
 * Place an order from the cart.
 *
 * The cart is sent as JSON in a hidden field, because a cart is structured data and
 * encoding it as repeated form fields makes the round trip lossy for variants and
 * modifiers. The JSON is parsed defensively and every id is validated downstream.
 */
export async function placeOrderAction(
  _previous: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const slug = String(formData.get('slug') ?? '');
  const token = String(formData.get('token') ?? '');
  /*
   * The table the guest named on the venue QR page (FR-020d). Optional: a venue with no
   * tables, or one that does not ask, places a venue-level order. The server validates
   * that any id given actually belongs to the venue the token resolves to.
   */
  const servicePointId = String(formData.get('servicePointId') ?? '').trim();
  const cartJson = String(formData.get('cart') ?? '[]');
  const customerName = String(formData.get('customerName') ?? '').trim();
  const customerPhone = String(formData.get('customerPhone') ?? '').trim();
  const notes = String(formData.get('notes') ?? '').trim();
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '').trim();
  /*
   * Supplied only when this browser holds the token for a bill it already opened, or was
   * explicitly given it. Absent means "order separately", which is the default.
   */
  const joinGuestToken = String(formData.get('joinGuestToken') ?? '').trim();

  if (slug === '' || token === '') {
    return { ...initialCheckoutState, status: 'error', errors: ['That QR code is not valid.'] };
  }

  let lines: CartLinePayload[];
  try {
    const parsed: unknown = JSON.parse(cartJson);
    if (!Array.isArray(parsed)) throw new Error('not an array');

    lines = parsed
      .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
      .map((entry) => ({
        itemId: String(entry['itemId'] ?? ''),
        variantId: entry['variantId'] === null || entry['variantId'] === undefined
          ? null
          : String(entry['variantId']),
        modifierIds: Array.isArray(entry['modifierIds'])
          ? entry['modifierIds'].map(String)
          : [],
        /*
         * Quantities are passed through as raw numbers and validated at the pricing
         * layer, which clamps nothing and refuses anything above the stored cap. Nothing
         * here is trusted; it is only transported.
         */
        quantities:
          typeof entry['quantities'] === 'object' && entry['quantities'] !== null
            ? Object.fromEntries(
                Object.entries(entry['quantities'] as Record<string, unknown>).map(
                  ([key, value]) => [key, Number(value)],
                ),
              )
            : {},
        quantity: Number(entry['quantity'] ?? 0),
        notes: String(entry['notes'] ?? ''),
      }))
      // A line without an item id is malformed; drop it rather than failing the whole
      // cart, because the rest may be perfectly good.
      .filter((line) => line.itemId !== '');
  } catch {
    return { ...initialCheckoutState, status: 'error', errors: ['The basket could not be read. Please reload the page.'] };
  }

  if (lines.length === 0) {
    return { ...initialCheckoutState, status: 'error', errors: ['Your basket is empty.'] };
  }

  /*
   * A signed-in customer account: link the order to their per-business `customers`
   * row (2026-12-24). Resolved from the verified session, never a form field. A guest
   * carries no customerId and the guest flow is unchanged.
   */
  let customerId: string | null = null;
  const signedIn = await getSignedInUser();
  if (signedIn !== null) {
    const { data: business } = await getServiceClient()
      .from('businesses')
      .select('id')
      .eq('slug', slug)
      .maybeSingle<{ id: string }>();
    if (business) {
      /*
       * The checkout name/phone are optional; keep the ones they already saved at
       * signup when the checkout left them blank, so the account does not overwrite a
       * real name with the email address.
       */
      const existing = await listCustomerRecords(signedIn.id);
      const record = existing.find((r) => r.businessId === business.id);
      const name = customerName || record?.name || signedIn.email || '';
      const phone = customerPhone || record?.phone || '';
      const saved = await upsertCustomerForBusiness({
        userId: signedIn.id,
        businessId: business.id,
        name,
        phone,
        email: signedIn.email ?? '',
      });
      if (saved) customerId = saved.id;
    }
  }

  const outcome: PlaceOrderOutcome = await placeOrder({
    businessSlug: slug,
    qrToken: token,
    lines,
    ...(servicePointId !== '' ? { servicePointId } : {}),
    ...(customerName !== '' ? { customerName } : {}),
    ...(customerPhone !== '' ? { customerPhone } : {}),
    ...(customerId !== null ? { customerId } : {}),
    ...(notes !== '' ? { notes } : {}),
    ...(idempotencyKey !== '' ? { idempotencyKey } : {}),
    ...(joinGuestToken !== '' ? { joinGuestToken } : {}),
  });

  if (!outcome.ok) {
    return { ...initialCheckoutState, status: 'error', errors: outcome.errors };
  }

  // The staff board and the console must not show a stale list.
  revalidatePath('/console/orders');

  return {
    status: 'placed',
    message: outcome.duplicate
      ? 'This order was already placed — here is the same reference.'
      : outcome.joined
        ? 'Added to the bill for this table.'
        : outcome.paymentStatus === 'pending_payment'
          ? 'Order received. Complete the payment to send it to the kitchen.'
          : 'Order placed. The kitchen has it.',
    errors: [],
    reference: outcome.reference,
    statusToken: outcome.statusToken === '' ? null : outcome.statusToken,
    totalFormatted: outcome.totalFormatted,
    guestToken: outcome.guestToken === '' ? null : outcome.guestToken,
    joined: outcome.joined,
    ...(outcome.paymentUrl !== undefined ? { paymentUrl: outcome.paymentUrl } : {}),
  };
}
