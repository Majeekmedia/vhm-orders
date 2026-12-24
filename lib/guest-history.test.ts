import { describe, expect, it } from 'vitest';
import {
  GUEST_HISTORY_TTL_MS,
  addGuestOrder,
  guestHistoryExpiryText,
  parseGuestHistory,
  pruneGuestHistory,
  removeGuestOrder,
} from './guest-history';
import type { GuestOrderEntry } from './guest-history';

const NOW = new Date('2026-12-24T19:00:00.000Z');

function entry(overrides: Partial<GuestOrderEntry> = {}): GuestOrderEntry {
  return {
    statusToken: 'a'.repeat(32),
    businessSlug: 'browser-test-kitchen',
    businessName: 'Browser Test Kitchen',
    reference: 'ORD-261224-00190',
    placedAt: new Date(NOW.getTime() - 60 * 60 * 1000).toISOString(), // 1h ago
    ...overrides,
  };
}

describe('guest history rules', () => {
  it('keeps an entry placed within the last 6 hours', () => {
    expect(pruneGuestHistory([entry()], NOW)).toHaveLength(1);
  });

  it('drops an entry older than 6 hours (auto clear)', () => {
    const old = entry({ placedAt: new Date(NOW.getTime() - GUEST_HISTORY_TTL_MS - 1000).toISOString() });
    expect(pruneGuestHistory([old], NOW)).toHaveLength(0);
  });

  it('expires on read, so a closed tab still expires', () => {
    const old = entry({ placedAt: new Date(NOW.getTime() - GUEST_HISTORY_TTL_MS - 1000).toISOString() });
    // Nothing called a timer; reading at a later time is enough.
    expect(pruneGuestHistory([old], new Date(NOW.getTime() + 1))).toHaveLength(0);
  });

  it('de-duplicates by status token', () => {
    expect(pruneGuestHistory([entry(), entry()], NOW)).toHaveLength(1);
  });

  it('adds newest first and replaces the same token', () => {
    const a = entry({ statusToken: 'a'.repeat(32) });
    const b = entry({
      statusToken: 'b'.repeat(32),
      reference: 'ORD-2',
      placedAt: new Date(NOW.getTime() - 30 * 60 * 1000).toISOString(),
    });
    const list = addGuestOrder([a], b, NOW);
    expect(list.map((e) => e.statusToken)).toEqual([b.statusToken, a.statusToken]);
    expect(addGuestOrder(list, { ...a, reference: 'ORD-1b' }, NOW)).toHaveLength(2);
  });

  it('removes a single entry at the guest request', () => {
    const list = [entry({ statusToken: 'a'.repeat(32) }), entry({ statusToken: 'b'.repeat(32) })];
    expect(removeGuestOrder(list, 'a'.repeat(32)).map((e) => e.statusToken)).toEqual(['b'.repeat(32)]);
  });

  it('parses storage defensively: garbage and bad shapes are ignored', () => {
    expect(parseGuestHistory(null)).toEqual([]);
    expect(parseGuestHistory('not json')).toEqual([]);
    expect(parseGuestHistory('{"not":"array"}')).toEqual([]);
    expect(parseGuestHistory('[{"statusToken":"x"}]')).toEqual([]);
    expect(parseGuestHistory(JSON.stringify([entry()]))).toHaveLength(1);
  });

  it('states the 6-hour lifetime to the guest', () => {
    const text = guestHistoryExpiryText();
    expect(text).toContain('6 hours');
    expect(text.toLowerCase()).toContain('this device');
  });
});
