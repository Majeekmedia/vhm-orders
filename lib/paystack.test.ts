/**
 * Paystack signature verification and webhook reconciliation (FR-027, FR-028, NFR-005).
 *
 * The signature check is the only thing separating a real payment confirmation from
 * a forged request, so it is proven here both ways: a valid signature passes, and a
 * tampered body / wrong secret / malformed header all fail. Reconciliation is pure,
 * so the amount/currency/duplicate rules are proven without a database.
 */

import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  verifyPaystackSignature,
  verifyPaystackTimestampedSignature,
  anyPaystackSignatureValid,
  webhookEventId,
  reconcileChargeSuccess,
  paystackReferenceForOrder,
  resolveWebhookSecret,
  type OurPaymentRow,
  type PaystackEvent,
} from './paystack';

const SECRET = 'sk_test_example_secret';

function sign(body: string, secret = SECRET): string {
  return createHmac('sha512', secret).update(body).digest('hex');
}

describe('verifyPaystackSignature (x-paystack-signature)', () => {
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'r', amount: 1000 } });

  it('accepts a valid signature over the raw body', () => {
    expect(verifyPaystackSignature(body, sign(body), SECRET)).toBe(true);
  });

  it('rejects a tampered body', () => {
    const tampered = body.replace('1000', '100000');
    expect(verifyPaystackSignature(tampered, sign(body), SECRET)).toBe(false);
  });

  it('rejects the wrong secret', () => {
    expect(verifyPaystackSignature(body, sign(body, 'other'), SECRET)).toBe(false);
  });

  it('rejects a missing, empty or malformed signature', () => {
    expect(verifyPaystackSignature(body, null, SECRET)).toBe(false);
    expect(verifyPaystackSignature(body, '', SECRET)).toBe(false);
    expect(verifyPaystackSignature(body, 'not-hex', SECRET)).toBe(false);
  });

  it('rejects when no secret is configured', () => {
    expect(verifyPaystackSignature(body, sign(body), '')).toBe(false);
  });

  it('works on a Buffer raw body', () => {
    const buf = Buffer.from(body, 'utf8');
    expect(verifyPaystackSignature(buf, sign(body), SECRET)).toBe(true);
  });
});

describe('verifyPaystackTimestampedSignature (Paystack-Signature)', () => {
  const body = '{"event":"charge.success"}';
  const t = 1_700_000_000;

  function header(timestamp: number, secret = SECRET, kid = 'whk_test'): string {
    const sig = createHmac('sha512', secret).update(`${timestamp}.${body}`).digest('hex');
    return `t=${timestamp},v1=${kid}:${sig}`;
  }

  it('accepts a fresh, valid signature', () => {
    expect(verifyPaystackTimestampedSignature(body, header(t), SECRET, t + 10)).toBe(true);
  });

  it('rejects a stale timestamp beyond 300 seconds (replay guard)', () => {
    expect(verifyPaystackTimestampedSignature(body, header(t), SECRET, t + 301)).toBe(false);
  });

  it('rejects a wrong secret', () => {
    expect(verifyPaystackTimestampedSignature(body, header(t, 'nope'), SECRET, t)).toBe(false);
  });

  it('accepts when any v1 signature matches (secret rotation)', () => {
    const oldSig = createHmac('sha512', 'old-secret').update(`${t}.${body}`).digest('hex');
    const newSig = createHmac('sha512', SECRET).update(`${t}.${body}`).digest('hex');
    const h = `t=${t},v1=whk_old:${oldSig},v1=whk_new:${newSig}`;
    expect(verifyPaystackTimestampedSignature(body, h, SECRET, t)).toBe(true);
  });
});

describe('anyPaystackSignatureValid', () => {
  const body = '{"event":"charge.success"}';

  it('passes if either scheme is valid', () => {
    expect(
      anyPaystackSignatureValid({
        rawBody: body,
        legacyHeader: sign(body),
        modernHeader: null,
        secret: SECRET,
      }),
    ).toBe(true);
  });

  it('fails if neither scheme is valid', () => {
    expect(
      anyPaystackSignatureValid({
        rawBody: body,
        legacyHeader: 'bad',
        modernHeader: 't=1,v1=whk:deadbeef',
        secret: SECRET,
      }),
    ).toBe(false);
  });
});

describe('webhookEventId (idempotency key, FR-028, NFR-005)', () => {
  it('is stable across retries of the same event', () => {
    const event: PaystackEvent = {
      event: 'charge.success',
      data: { id: 987654, reference: 'vhm-order-1' },
    };
    expect(webhookEventId(event)).toBe('charge.success:987654');
    expect(webhookEventId(event)).toBe(webhookEventId({ ...event }));
  });

  it('falls back to the reference when the transaction id is absent', () => {
    const event: PaystackEvent = { event: 'charge.success', data: { reference: 'vhm-order-2' } };
    expect(webhookEventId(event)).toBe('charge.success:vhm-order-2');
  });
});

describe('reconcileChargeSuccess (FR-028)', () => {
  const payment: OurPaymentRow = {
    id: 'pay-1',
    orderId: 'order-1',
    businessId: 'biz-1',
    providerRef: 'vhm-order-1',
    amountKobo: 1_000_000,
    currency: 'NGN',
    status: 'pending',
  };

  const event = (over: Partial<PaystackEvent['data']> = {}, type = 'charge.success'): PaystackEvent => ({
    event: type,
    data: { status: 'success', amount: 1_000_000, currency: 'NGN', reference: 'vhm-order-1', ...over },
  });

  it('confirms a matching successful charge', () => {
    const result = reconcileChargeSuccess(event(), payment);
    expect(result.kind).toBe('confirm');
  });

  it('ignores a non-charge.success event', () => {
    expect(reconcileChargeSuccess(event({}, 'transfer.success'), payment).kind).toBe('ignore');
  });

  it('ignores an unsuccessful charge', () => {
    expect(reconcileChargeSuccess(event({ status: 'failed' }), payment).kind).toBe('ignore');
  });

  it('quarantines when there is no matching payment row', () => {
    expect(reconcileChargeSuccess(event(), null).kind).toBe('quarantine');
  });

  it('treats an already-confirmed payment as a duplicate (idempotent)', () => {
    const result = reconcileChargeSuccess(event(), { ...payment, status: 'success' });
    expect(result.kind).toBe('duplicate');
  });

  it('quarantines an amount mismatch — never credits a wrong amount', () => {
    const result = reconcileChargeSuccess(event({ amount: 999 }), payment);
    expect(result.kind).toBe('quarantine');
    if (result.kind === 'quarantine') expect(result.reason).toContain('amount');
  });

  it('quarantines a currency mismatch', () => {
    const result = reconcileChargeSuccess(event({ currency: 'USD' }), payment);
    expect(result.kind).toBe('quarantine');
    if (result.kind === 'quarantine') expect(result.reason).toContain('currency');
  });
});

describe('paystackReferenceForOrder', () => {
  it('is deterministic per order', () => {
    expect(paystackReferenceForOrder('abc')).toBe('vhm-abc');
    expect(paystackReferenceForOrder('abc')).toBe(paystackReferenceForOrder('abc'));
  });
});

describe('resolveWebhookSecret (which secret verifies a webhook)', () => {
  it('prefers PAYSTACK_WEBHOOK_SECRET when Paystack shows one', () => {
    expect(
      resolveWebhookSecret({ webhookSecret: 'whsec_abc', secretKey: 'sk_test_xyz' }),
    ).toBe('whsec_abc');
  });

  it('falls back to PAYSTACK_SECRET_KEY when no signing secret exists (test mode)', () => {
    // Paystack test mode shows Test Secret Key / Test Public Key / Callback / Webhook URL only.
    expect(resolveWebhookSecret({ webhookSecret: undefined, secretKey: 'sk_test_xyz' })).toBe(
      'sk_test_xyz',
    );
  });

  it('treats an EMPTY PAYSTACK_WEBHOOK_SECRET as absent (does not disable the webhook)', () => {
    expect(resolveWebhookSecret({ webhookSecret: '', secretKey: 'sk_test_xyz' })).toBe('sk_test_xyz');
    expect(resolveWebhookSecret({ webhookSecret: '   ', secretKey: 'sk_test_xyz' })).toBe(
      'sk_test_xyz',
    );
  });

  it('returns empty string when neither is configured (so the route answers 503)', () => {
    expect(resolveWebhookSecret({})).toBe('');
    expect(resolveWebhookSecret({ webhookSecret: '', secretKey: '' })).toBe('');
  });
});
