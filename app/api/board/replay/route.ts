/**
 * Replay a queued offline board action (FR-065).
 *
 * The board's offline queue POSTs one action at a time, in the order it was queued.
 * This route rebuilds a FormData and calls the same `advanceOrderAction` the online
 * button uses, so there is exactly one implementation of the state machine, the refund
 * rule and the permission check. The server remains the authority: if the action is now
 * illegal (another staff member already moved the order), the action returns its error
 * message and the client reports it once and drops the entry.
 */

import { NextResponse } from 'next/server';
import { advanceOrderAction } from '@/app/console/orders/actions';
import { getConsoleContext } from '@/lib/console-context';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  // A signed-out caller is an auth failure, not a board conflict: report 401 so the
  // client does not record it as a rejected action.
  const context = await getConsoleContext();
  if (!context) {
    return NextResponse.json({ status: 'error', message: 'Not signed in.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: 'Invalid body' }, { status: 400 });
  }

  const obj = (body ?? {}) as Record<string, unknown>;
  const formData = new FormData();
  for (const key of ['orderId', 'action', 'reasonId', 'reasonText', 'refundDecision']) {
    const value = obj[key];
    if (typeof value === 'string' && value !== '') formData.set(key, value);
  }

  const result = await advanceOrderAction({ status: 'idle', message: null }, formData);
  return NextResponse.json(result, { status: result.status === 'error' ? 409 : 200 });
}
