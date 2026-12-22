/**
 * Paystack webhook (FR-027, FR-028, NFR-005).
 *
 * The endpoint Paystack calls when a transaction succeeds. It is the ONLY thing that
 * can mark an online payment `paid` — the browser return page carries no authority.
 *
 * ## The raw body is the signature input
 *
 * Paystack signs the exact bytes it sends. Parsing then re-serialising the JSON can
 * reorder keys or change whitespace and the HMAC would no longer match, so the body
 * is read with `request.text()` and verified BEFORE it is parsed.
 *
 * ## Always answer 200 quickly
 *
 * Paystack retries a non-200 for hours. Any outcome we can decide (credited,
 * duplicate, quarantined, ignored) is a 200: the event was received and handled.
 * A 500 is reserved for "we could not record it — please retry", which is the one
 * case where a retry is actually useful.
 */

import { NextResponse } from 'next/server';
import {
  anyPaystackSignatureValid,
  resolveWebhookSecret,
  type PaystackEvent,
} from '@/lib/paystack';
import { processPaystackWebhook } from '@/lib/payment-webhook';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  /*
   * Which secret verifies the signature: `PAYSTACK_WEBHOOK_SECRET` when Paystack
   * shows one, otherwise the `PAYSTACK_SECRET_KEY` (test mode has no separate
   * signing secret — the classic `x-paystack-signature` is HMAC-SHA512 of the raw
   * body using the secret key). See `resolveWebhookSecret` in lib/paystack.ts.
   */
  const secret = resolveWebhookSecret({
    webhookSecret: process.env['PAYSTACK_WEBHOOK_SECRET'],
    secretKey: process.env['PAYSTACK_SECRET_KEY'],
  });

  if (secret === '') {
    // No secret configured: we cannot verify anything, so we must not confirm payments.
    console.error('[webhook] neither PAYSTACK_WEBHOOK_SECRET nor PAYSTACK_SECRET_KEY is configured');
    return NextResponse.json({ error: 'Webhook not configured.' }, { status: 503 });
  }

  // Read the RAW body once, then verify before parsing.
  const rawBody = await request.text();

  const signatureValid = anyPaystackSignatureValid({
    rawBody,
    legacyHeader: request.headers.get('x-paystack-signature'),
    modernHeader: request.headers.get('paystack-signature'),
    secret,
  });

  if (!signatureValid) {
    console.warn('[webhook] rejected: invalid signature');
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }

  let event: PaystackEvent;
  try {
    event = JSON.parse(rawBody) as PaystackEvent;
  } catch {
    return NextResponse.json({ error: 'Malformed payload.' }, { status: 400 });
  }

  try {
    const outcome = await processPaystackWebhook(event);
    if (outcome.kind === 'failed') {
      // The only outcome worth a retry: we could not persist the event.
      return NextResponse.json({ error: outcome.reason }, { status: 500 });
    }
    // Everything else is handled (credited / duplicate / quarantined / ignored).
    return NextResponse.json({ received: true, outcome: outcome.kind }, { status: 200 });
  } catch (error) {
    console.error('[webhook] unexpected error', { message: error instanceof Error ? error.message : 'unknown' });
    return NextResponse.json({ error: 'Webhook processing failed.' }, { status: 500 });
  }
}
