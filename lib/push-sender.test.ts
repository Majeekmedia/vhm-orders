/**
 * Push sender boundary tests (FR-039, FR-064).
 *
 * The network transport and the database are covered by the live suite and by the
 * pure helpers in `lib/push.test.ts`. What is proved here is the property that makes
 * push safe to call from an order action at all: when push is not configured it does
 * nothing — no query, no throw — so a missing VAPID key can never fail an order.
 */

import { describe, expect, it, vi } from 'vitest';
import { notifyCustomerOrderReady, notifyStaffOfAcceptedOrder, schedulePush } from './push-sender';

describe('push sender is inert when not configured (FR-064)', () => {
  it('notifyStaffOfAcceptedOrder returns 0 with a null config and makes no request', async () => {
    const transport = vi.fn();
    const count = await notifyStaffOfAcceptedOrder('order-1', 'biz-1', {
      config: null,
      transport,
    });
    expect(count).toBe(0);
    expect(transport).not.toHaveBeenCalled();
  });

  it('notifyCustomerOrderReady returns 0 with a null config and makes no request', async () => {
    const transport = vi.fn();
    const count = await notifyCustomerOrderReady('order-1', 'biz-1', {
      config: null,
      transport,
    });
    expect(count).toBe(0);
    expect(transport).not.toHaveBeenCalled();
  });
});

describe('schedulePush', () => {
  it('never throws synchronously, even when the task rejects', () => {
    // In a request scope this defers via next/server `after`; outside one it runs
    // detached. Either way a failed notification must not surface to the caller.
    expect(() => schedulePush(() => Promise.reject(new Error('boom')))).not.toThrow();
  });
});
