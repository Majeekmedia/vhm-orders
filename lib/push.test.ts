import { describe, expect, it } from 'vitest';
import {
  customerReadyPayload,
  describeSendError,
  isPushAudience,
  pushConfig,
  pushTriggerForStatus,
  readPushSubscription,
  sendErrorStatus,
  shouldRemoveSubscription,
  staffTicketPayload,
  stationMatches,
} from './push';

describe('readPushSubscription', () => {
  it('reads a valid browser push subscription', () => {
    const sub = readPushSubscription({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: 'BPkey', auth: 'authkey' },
    });
    expect(sub).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      p256dh: 'BPkey',
      auth: 'authkey',
    });
  });

  it('rejects a non-https endpoint', () => {
    expect(
      readPushSubscription({
        endpoint: 'http://insecure.example/x',
        keys: { p256dh: 'a', auth: 'b' },
      }),
    ).toBeNull();
  });

  it('rejects a subscription missing keys', () => {
    expect(readPushSubscription({ endpoint: 'https://x.test/a', keys: {} })).toBeNull();
  });

  it('rejects non-objects', () => {
    expect(readPushSubscription(null)).toBeNull();
    expect(readPushSubscription('nope')).toBeNull();
  });
});

describe('isPushAudience', () => {
  it('accepts only the two known audiences', () => {
    expect(isPushAudience('staff_station')).toBe(true);
    expect(isPushAudience('customer_ready')).toBe(true);
    expect(isPushAudience('everyone')).toBe(false);
  });
});

describe('pushTriggerForStatus (FR-039, FR-064)', () => {
  it('notifies staff when an order is accepted and the customer when it is ready', () => {
    expect(pushTriggerForStatus('accepted')).toBe('staff');
    expect(pushTriggerForStatus('ready')).toBe('customer');
  });

  it('notifies nobody for any other status', () => {
    for (const status of ['new', 'preparing', 'served', 'completed', 'rejected', 'cancelled']) {
      expect(pushTriggerForStatus(status)).toBeNull();
    }
  });
});

describe('pushConfig (FR-039, FR-064)', () => {
  it('returns null when the keys are missing so sending is skipped, not crashed on', () => {
    expect(pushConfig({})).toBeNull();
    expect(pushConfig({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'only-public' })).toBeNull();
  });

  it('reads the keypair and derives an https subject from the base domain', () => {
    const config = pushConfig({
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      PLATFORM_BASE_DOMAIN: 'order.vhm.ng',
    });
    expect(config).toEqual({
      subject: 'https://order.vhm.ng',
      publicKey: 'pub',
      privateKey: 'priv',
    });
  });

  it('prefers an explicit VAPID_SUBJECT when one is set', () => {
    const config = pushConfig({
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      VAPID_SUBJECT: 'mailto:orders@vhm.ng',
    });
    expect(config?.subject).toBe('mailto:orders@vhm.ng');
  });
});

describe('stationMatches (FR-039)', () => {
  it('a broad subscription (no station) receives every ticket', () => {
    expect(stationMatches(null, [])).toBe(true);
    expect(stationMatches(null, ['kitchen'])).toBe(true);
  });

  it('a pinned subscription receives only its station tickets', () => {
    expect(stationMatches('kitchen', ['kitchen', 'bar'])).toBe(true);
    expect(stationMatches('kitchen', ['bar'])).toBe(false);
  });

  it('a pinned subscription is not woken for an order with no station', () => {
    expect(stationMatches('kitchen', [])).toBe(false);
  });
});

describe('notification payloads', () => {
  it('a staff ticket names the station when pinned and otherwise says new order', () => {
    const pinned = staffTicketPayload({
      reference: 'ORD-1',
      stationLabel: 'Kitchen',
      tableLabel: 'Table 4',
      source: { PLATFORM_BASE_DOMAIN: 'order.vhm.ng' },
    });
    expect(pinned.title).toContain('Kitchen');
    expect(pinned.title).toContain('ORD-1');
    expect(pinned.body).toContain('Table 4');
    expect(pinned.url).toBe('https://order.vhm.ng/console/orders');

    const broad = staffTicketPayload({
      reference: 'ORD-1',
      stationLabel: '',
      tableLabel: null,
      source: { PLATFORM_BASE_DOMAIN: 'order.vhm.ng' },
    });
    expect(broad.title).not.toContain('Kitchen');
    expect(broad.title).toContain('ORD-1');
  });

  it('a customer ready payload points at the status page and carries no price', () => {
    const payload = customerReadyPayload({
      reference: 'ORD-2',
      statusUrl: 'https://order.vhm.ng/zema/order/abc',
    });
    expect(payload.title).toBe('Your order is ready');
    expect(payload.url).toBe('https://order.vhm.ng/zema/order/abc');
    expect(payload.body).toContain('ORD-2');
    expect(payload.body).not.toMatch(/[0-9],[0-9]/); // no price formatting leaks into a push
  });
});

describe('delivery policy', () => {
  it('deletes a subscription only on 404 or 410 (gone / expired)', () => {
    expect(shouldRemoveSubscription(404)).toBe(true);
    expect(shouldRemoveSubscription(410)).toBe(true);
    expect(shouldRemoveSubscription(429)).toBe(false);
    expect(shouldRemoveSubscription(500)).toBe(false);
    expect(shouldRemoveSubscription(null)).toBe(false);
  });

  it('records a short, value-free error code rather than the message', () => {
    expect(describeSendError({ statusCode: 503 })).toBe('http_503');
    expect(describeSendError({ code: 'ECONNREFUSED' })).toBe('ECONNREFUSED');
    expect(describeSendError(new Error('secret-token-in-url'))).toBe('Error');
    expect(describeSendError('nope')).toBe('unknown');
  });

  it('extracts the HTTP status carried by a web-push error', () => {
    expect(sendErrorStatus({ statusCode: 410 })).toBe(410);
    expect(sendErrorStatus(new Error('network'))).toBeNull();
  });
});
