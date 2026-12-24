import { describe, expect, it } from 'vitest';
import {
  commissionPaidKobo,
  defaultReportRange,
  groupByVenue,
  localMidnightUtc,
  localToday,
  nextDate,
  paymentBucket,
  resolveReportRange,
  summariseOrders,
  summarisePayouts,
  summariseStaffActivity,
  topItems,
  type ReportOrderRow,
} from './reports';

// 2026-12-24 12:00 UTC
const NOW = new Date('2026-12-24T12:00:00.000Z');
const TZ = 'Africa/Lagos'; // UTC+1, no DST

function order(overrides: Partial<ReportOrderRow> = {}): ReportOrderRow {
  return {
    id: 'o1',
    venueId: 'v1',
    paymentStatus: 'paid',
    paymentMethod: 'online',
    totalKobo: 100_000,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('payment buckets (FR-058)', () => {
  it('separates online, cash, unpaid and refunded', () => {
    expect(paymentBucket({ paymentStatus: 'paid', paymentMethod: 'online' })).toBe('online');
    expect(paymentBucket({ paymentStatus: 'paid', paymentMethod: 'cash' })).toBe('cash');
    expect(paymentBucket({ paymentStatus: 'pending_payment', paymentMethod: 'online' })).toBe('unpaid');
    expect(paymentBucket({ paymentStatus: 'unpaid', paymentMethod: null })).toBe('unpaid');
    expect(paymentBucket({ paymentStatus: 'refunded', paymentMethod: 'online' })).toBe('refunded');
    expect(paymentBucket({ paymentStatus: 'partially_refunded', paymentMethod: 'online' })).toBe('refunded');
  });

  it('treats a paid order with no method as online (the platform is online-only)', () => {
    expect(paymentBucket({ paymentStatus: 'paid', paymentMethod: null })).toBe('online');
  });
});

describe('summariseOrders', () => {
  it('totals each bucket and never mixes them', () => {
    const summary = summariseOrders([
      order({ id: 'a', paymentStatus: 'paid', paymentMethod: 'online', totalKobo: 100_000 }),
      order({ id: 'b', paymentStatus: 'paid', paymentMethod: 'online', totalKobo: 50_000 }),
      order({ id: 'c', paymentStatus: 'paid', paymentMethod: 'cash', totalKobo: 20_000 }),
      order({ id: 'd', paymentStatus: 'pending_payment', paymentMethod: 'online', totalKobo: 70_000 }),
      order({ id: 'e', paymentStatus: 'refunded', paymentMethod: 'online', totalKobo: 30_000 }),
    ]);
    expect(summary.onlineKobo).toBe(150_000);
    expect(summary.cashKobo).toBe(20_000);
    expect(summary.unpaidKobo).toBe(70_000);
    expect(summary.refundedKobo).toBe(30_000);
    expect(summary.salesKobo).toBe(170_000);
    expect(summary.paidCount).toBe(3);
    expect(summary.unpaidCount).toBe(1);
    expect(summary.refundedCount).toBe(1);
  });

  it('rounds AOV to the nearest kobo (integer money)', () => {
    const summary = summariseOrders([
      order({ id: 'a', totalKobo: 1000 }),
      order({ id: 'b', totalKobo: 1000 }),
      order({ id: 'c', totalKobo: 1001 }),
    ]);
    // 3001 / 3 = 1000.333 -> 1000
    expect(summary.averageOrderKobo).toBe(1000);
    expect(Number.isInteger(summary.averageOrderKobo)).toBe(true);
  });

  it('has a zero AOV with no paid orders', () => {
    const summary = summariseOrders([order({ paymentStatus: 'pending_payment' })]);
    expect(summary.paidCount).toBe(0);
    expect(summary.averageOrderKobo).toBe(0);
  });

  it('refunded orders are excluded from sales', () => {
    const summary = summariseOrders([order({ paymentStatus: 'refunded', totalKobo: 5000 })]);
    expect(summary.salesKobo).toBe(0);
    expect(summary.refundedKobo).toBe(5000);
  });
});

describe('groupByVenue (FR-057 acceptance)', () => {
  const venues = [
    { id: 'v1', name: 'Main Restaurant' },
    { id: 'v2', name: 'Bar' },
  ];

  it('the sum of venue rows equals the consolidated total with no double counting', () => {
    const orders = [
      order({ id: 'a', venueId: 'v1', totalKobo: 100_000 }),
      order({ id: 'b', venueId: 'v2', totalKobo: 50_000 }),
      order({ id: 'c', venueId: null, totalKobo: 20_000 }),
    ];
    const rows = groupByVenue(orders, venues, null);
    const total = summariseOrders(orders);

    const sumOfVenues = rows.reduce((sum, row) => sum + row.summary.salesKobo, 0);
    expect(sumOfVenues).toBe(total.salesKobo);
    expect(rows.map((r) => r.venueName)).toEqual(['Bar', 'Main Restaurant', '(no venue)']);
  });

  it('filters to one venue when asked', () => {
    const orders = [
      order({ id: 'a', venueId: 'v1', totalKobo: 100_000 }),
      order({ id: 'b', venueId: 'v2', totalKobo: 50_000 }),
    ];
    const rows = groupByVenue(orders, venues, 'v2');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.venueName).toBe('Bar');
    expect(rows[0]?.summary.salesKobo).toBe(50_000);
  });

  it('shows no rows when there are no orders', () => {
    expect(groupByVenue([], venues, null)).toEqual([]);
  });
});

describe('topItems', () => {
  it('sorts by amount, aggregates the same name, and respects the limit', () => {
    const rows = topItems(
      [
        { orderId: 'a', name: 'Jollof Rice', qty: 2, lineTotalKobo: 1_000_000 },
        { orderId: 'b', name: 'Jollof Rice', qty: 1, lineTotalKobo: 500_000 },
        { orderId: 'a', name: 'Suya', qty: 5, lineTotalKobo: 1_000_000 },
        { orderId: 'a', name: 'Water', qty: 1, lineTotalKobo: 100_000 },
      ],
      2,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]?.name).toBe('Jollof Rice');
    expect(rows[0]?.qty).toBe(3);
    expect(rows[0]?.amountKobo).toBe(1_500_000);
    expect(rows[1]?.name).toBe('Suya');
  });
});

describe('range handling in the business timezone', () => {
  it('local midnight is the correct UTC instant for Lagos (UTC+1)', () => {
    expect(localMidnightUtc('2026-12-24', TZ).toISOString()).toBe('2026-12-23T23:00:00.000Z');
  });

  it('resolves an inclusive range to [start, next-day-midnight) UTC instants', () => {
    const range = resolveReportRange('2026-12-20', '2026-12-24', TZ);
    expect(range.startUtc).toBe('2026-12-19T23:00:00.000Z');
    expect(range.endUtc).toBe('2026-12-24T23:00:00.000Z');
  });

  it('nextDate rolls over months and years', () => {
    expect(nextDate('2026-12-31')).toBe('2027-01-01');
    expect(nextDate('2026-02-28')).toBe('2026-03-01');
  });

  it('localToday and defaultReportRange use the business date', () => {
    expect(localToday(NOW, TZ)).toBe('2026-12-24');
    expect(defaultReportRange(NOW, TZ, 30)).toEqual({ from: '2026-11-25', to: '2026-12-24' });
  });
});

describe('commission and payouts', () => {
  it('commission paid counts the magnitude of commission entries only', () => {
    const total = commissionPaidKobo([
      { entryType: 'order_payment', amountKobo: 505_000, createdAt: '' },
      { entryType: 'commission', amountKobo: -12_500, createdAt: '' },
      { entryType: 'commission', amountKobo: -1_000, createdAt: '' },
      { entryType: 'payout', amountKobo: -400_000, createdAt: '' },
    ]);
    expect(total).toBe(13_500);
  });

  it('payouts split paid vs in-flight', () => {
    const result = summarisePayouts([
      { amountKobo: 100_000, status: 'paid', requestedAt: '' },
      { amountKobo: 50_000, status: 'requested', requestedAt: '' },
      { amountKobo: 25_000, status: 'processing', requestedAt: '' },
      { amountKobo: 75_000, status: 'failed', requestedAt: '' },
    ]);
    expect(result.paidKobo).toBe(100_000);
    expect(result.pendingKobo).toBe(75_000);
  });
});

describe('summariseStaffActivity (FR-059)', () => {
  const names = new Map([
    ['u1', 'Majeek Staff'],
    ['u2', 'Chris Wilson'],
  ]);

  it('attributes actions to the acting user with counts', () => {
    const activity = summariseStaffActivity(
      [
        { actorId: 'u1', toStatus: 'accepted', reason: '', createdAt: '' },
        { actorId: 'u1', toStatus: 'accepted', reason: '', createdAt: '' },
        { actorId: 'u1', toStatus: 'served', reason: '', createdAt: '' },
        { actorId: 'u2', toStatus: 'cancelled', reason: 'cancel - wrong order - refund=refund', createdAt: '' },
        { actorId: 'u2', toStatus: 'rejected', reason: 'reject - sold out', createdAt: '' },
        { actorId: null, toStatus: 'accepted', reason: '', createdAt: '' },
      ],
      [
        { completedBy: 'u1', completedAt: '2026-12-24T10:00:00.000Z', status: 'done' },
        { completedBy: 'u1', completedAt: null, status: 'open' },
      ],
      names,
    );
    const majeek = activity.find((row) => row.actorId === 'u1');
    expect(majeek).toMatchObject({ accepted: 2, cancelled: 0, rejected: 0, refunds: 0, tasksCompleted: 1 });
    const chris = activity.find((row) => row.actorId === 'u2');
    expect(chris).toMatchObject({ cancelled: 1, rejected: 1, refunds: 1 });
  });

  it('counts a refund from the cancel reason it was recorded with', () => {
    const activity = summariseStaffActivity(
      [{ actorId: 'u1', toStatus: 'cancelled', reason: 'cancel - requested - refund=no_refund', createdAt: '' }],
      [],
      names,
    );
    expect(activity[0]?.cancelled).toBe(1);
    expect(activity[0]?.refunds).toBe(0);
  });

  it('sorts the busiest person first and is empty with no activity', () => {
    const activity = summariseStaffActivity(
      [
        { actorId: 'u1', toStatus: 'accepted', reason: '', createdAt: '' },
        { actorId: 'u2', toStatus: 'accepted', reason: '', createdAt: '' },
        { actorId: 'u2', toStatus: 'accepted', reason: '', createdAt: '' },
      ],
      [],
      names,
    );
    expect(activity[0]?.actorId).toBe('u2');
    expect(summariseStaffActivity([], [], names)).toEqual([]);
  });
});
