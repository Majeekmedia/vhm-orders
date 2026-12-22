/**
 * Idle session auto-close (FR-019).
 *
 * The rule that matters: a table that a party walked away from must not stay open
 * forever, but a table with live work in progress must never be swept. Both directions
 * are asserted — a sweep that closes too much hides a ticket from the kitchen, and one
 * that closes nothing leaves the next guest blocked.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IDLE_HOURS,
  runIdleSweep,
  selectIdleSessions,
  shouldCloseSessionOnTouch,
  type IdleCloseStore,
  type IdleSession,
} from './idle-close';

const NOW = new Date('2026-12-15T12:00:00.000Z');

function session(over: Partial<IdleSession> = {}): IdleSession {
  return {
    id: 'session-1',
    businessId: 'business-1',
    servicePointId: 'point-1',
    lastActivityAt: '2026-12-15T11:00:00.000Z', // one hour ago
    openOrderCount: 0,
    ...over,
  };
}

describe('selectIdleSessions', () => {
  it('closes a session idle beyond the configured period', () => {
    const stale = session({ lastActivityAt: '2026-12-15T05:00:00.000Z' }); // 7 hours ago
    expect(selectIdleSessions([stale], NOW)).toEqual([stale]);
  });

  it('leaves a session active inside the period alone', () => {
    expect(selectIdleSessions([session()], NOW)).toEqual([]);
  });

  it('never closes a session with an order still in progress', () => {
    const busy = session({
      lastActivityAt: '2026-12-15T01:00:00.000Z', // 11 hours ago
      openOrderCount: 1,
    });
    expect(selectIdleSessions([busy], NOW)).toEqual([]);
  });

  it('uses six hours as the default idle period', () => {
    expect(DEFAULT_IDLE_HOURS).toBe(6);
    // Exactly at the boundary is not "beyond" it.
    const atBoundary = session({ lastActivityAt: '2026-12-15T06:00:00.000Z' }); // 6h ago
    expect(selectIdleSessions([atBoundary], NOW)).toEqual([]);
    const justPast = session({ lastActivityAt: '2026-12-15T05:59:00.000Z' }); // 6h01m ago
    expect(selectIdleSessions([justPast], NOW)).toEqual([justPast]);
  });

  it('honours a custom idle period', () => {
    const twoHoursAgo = session({ lastActivityAt: '2026-12-15T10:00:00.000Z' });
    expect(selectIdleSessions([twoHoursAgo], NOW, 1)).toEqual([twoHoursAgo]);
  });

  it('ignores a row with an unparseable activity time rather than guessing', () => {
    const broken = session({ lastActivityAt: 'not-a-date' });
    expect(selectIdleSessions([broken], NOW)).toEqual([]);
  });
});

describe('runIdleSweep', () => {
  function makeStore(sessions: readonly IdleSession[]) {
    const closed: IdleSession[] = [];
    const store: IdleCloseStore = {
      async findOpenSessions() {
        return sessions;
      },
      async closeSession(s) {
        closed.push(s);
      },
    };
    return { store, closed };
  }

  it('closes only the stale sessions and reports the counts', async () => {
    const stale = session({ id: 'stale', lastActivityAt: '2026-12-15T00:00:00.000Z' });
    const active = session({ id: 'active' });
    const busy = session({
      id: 'busy',
      lastActivityAt: '2026-12-15T00:00:00.000Z',
      openOrderCount: 2,
    });

    const { store, closed } = makeStore([stale, active, busy]);
    const result = await runIdleSweep(store, { now: NOW });

    expect(closed.map((s) => s.id)).toEqual(['stale']);
    expect(result).toEqual({ scanned: 3, closed: 1, skippedWithOrders: 1 });
  });

  it('is idempotent: a second sweep closes nothing', async () => {
    const stale = session({ id: 'stale', lastActivityAt: '2026-12-15T00:00:00.000Z' });
    const remaining: IdleSession[] = [stale];
    const closed: IdleSession[] = [];
    const store: IdleCloseStore = {
      async findOpenSessions() {
        return remaining;
      },
      async closeSession(s) {
        closed.push(s);
        const index = remaining.indexOf(s);
        if (index !== -1) remaining.splice(index, 1);
      },
    };

    await runIdleSweep(store, { now: NOW });
    const second = await runIdleSweep(store, { now: NOW });

    expect(closed).toHaveLength(1);
    expect(second.closed).toBe(0);
  });
});

describe('shouldCloseSessionOnTouch (lazy sweep on order placement, FR-019)', () => {
  it('closes an abandoned session with no open order', () => {
    const stale = session({ lastActivityAt: '2026-12-15T00:00:00.000Z' });
    expect(shouldCloseSessionOnTouch(stale, NOW)).toBe(true);
  });

  it('keeps an active session', () => {
    expect(shouldCloseSessionOnTouch(session(), NOW)).toBe(false);
  });

  it('never closes a session that still has an open order, however idle', () => {
    const busy = session({
      lastActivityAt: '2026-12-15T00:00:00.000Z',
      openOrderCount: 1,
    });
    expect(shouldCloseSessionOnTouch(busy, NOW)).toBe(false);
  });
});
