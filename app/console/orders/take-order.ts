/**
 * A staff member takes an order on a guest's behalf (FR-023).
 *
 * ## The two things this file must not do
 *
 *   1. **It must not price anything.** It receives item ids, variant ids, modifier ids and
 *      quantities, and nothing else. `lib/place-order.ts` computes every kobo from the
 *      catalogue, using the same code that prices a guest's own order. If a waiter's
 *      screen could send a price, the console would become a way to discount silently.
 *   2. **It must not trust the table id.** The table is checked against this business
 *      inside `placeStaffOrder`, in the same query that fetches it, so a table id from
 *      another tenant cannot resolve.
 *
 * ## Why `order.create.staff` and not `order.accept`
 *
 * Taking an order is not the same act as accepting one. A waiter may type an order and a
 * manager may accept it; a kitchen hand may do neither. They are separate permissions
 * because they are separate jobs, and the preset roles already reflect that.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { placeStaffOrder, type PlaceOrderOutcome } from '@/lib/place-order';

export interface TakeOrderState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
  readonly errors: readonly string[];
  /** The reference to quote back to the guest. */
  readonly reference: string | null;
  readonly totalFormatted: string | null;
}

/** One line as the browser sends it: ids and a quantity, never a price. */
interface CartLinePayload {
  readonly itemId: string;
  readonly variantId?: string | null;
  readonly modifierIds?: readonly string[];
  readonly quantities?: Readonly<Record<string, number>>;
  readonly quantity: number;
  readonly notes?: string;
}

export async function takeOrderAction(
  _previous: TakeOrderState,
  formData: FormData,
): Promise<TakeOrderState> {
  const context = await getConsoleContext();
  if (!context) return { ...FAILED, errors: ['Not signed in.'] };

  if (!allows(context.actor, 'order.create.staff')) {
    return {
      ...FAILED,
      errors: ['Your role does not include permission to take orders (order.create.staff).'],
    };
  }

  const servicePointId = String(formData.get('servicePointId') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(servicePointId)) {
    return { ...FAILED, errors: ['Choose a table for this order.'] };
  }

  const customerName = String(formData.get('customerName') ?? '').trim();
  const notes = String(formData.get('notes') ?? '').trim();
  const guestCountRaw = String(formData.get('guestCount') ?? '').trim();
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '').trim();

  let guestCount: number | undefined;
  if (guestCountRaw !== '') {
    const parsed = Number(guestCountRaw);
    // Refused rather than clamped: a waiter typing "20" for a two-top has made a mistake,
    // and silently writing 2 would hide it.
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 500) {
      return { ...FAILED, errors: ['Guest count must be a whole number between 0 and 500.'] };
    }
    guestCount = parsed;
  }

  let lines: CartLinePayload[];
  try {
    const parsed: unknown = JSON.parse(String(formData.get('cart') ?? '[]'));
    if (!Array.isArray(parsed)) throw new Error('not an array');

    lines = parsed
      .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
      .map((entry) => ({
        itemId: String(entry['itemId'] ?? ''),
        variantId:
          entry['variantId'] === null || entry['variantId'] === undefined
            ? null
            : String(entry['variantId']),
        modifierIds: Array.isArray(entry['modifierIds']) ? entry['modifierIds'].map(String) : [],
        quantities:
          typeof entry['quantities'] === 'object' && entry['quantities'] !== null
            ? Object.fromEntries(
                Object.entries(entry['quantities'] as Record<string, unknown>).map(([key, value]) => [
                  key,
                  Number(value),
                ]),
              )
            : {},
        quantity: Number(entry['quantity'] ?? 0),
        notes: String(entry['notes'] ?? ''),
      }))
      .filter((line) => line.itemId !== '');
  } catch {
    return { ...FAILED, errors: ['The order could not be read. Please reload the page.'] };
  }

  if (lines.length === 0) return { ...FAILED, errors: ['Add at least one item.'] };

  const outcome: PlaceOrderOutcome = await placeStaffOrder({
    businessId: context.business.id,
    servicePointId,
    lines,
    createdBy: context.actor.userId,
    ...(customerName !== '' ? { customerName } : {}),
    ...(notes !== '' ? { notes } : {}),
    ...(guestCount !== undefined ? { guestCount } : {}),
    ...(idempotencyKey !== '' ? { idempotencyKey } : {}),
  });

  if (!outcome.ok) return { ...FAILED, errors: outcome.errors };

  // The board must show it immediately — a waiter who cannot see the order assumes it
  // failed and types it again.
  revalidatePath('/console/orders');

  return {
    status: 'ok',
    message: outcome.duplicate
      ? `${outcome.reference} was already taken — here is the same reference.`
      : `${outcome.reference} created. The guest pays online and the kitchen accepts once payment is confirmed.`,
    errors: [],
    reference: outcome.reference,
    totalFormatted: outcome.totalFormatted,
  };
}

const FAILED: TakeOrderState = {
  status: 'error',
  message: null,
  errors: [],
  reference: null,
  totalFormatted: null,
};
