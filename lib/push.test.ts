import { describe, expect, it } from 'vitest';
import { isPushAudience, readPushSubscription } from './push';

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
