import { describe, expect, it } from 'vitest';
import { overviewMetrics, overviewRange, type ConsoleOverview } from './console-overview';

/**
 * The dashboard's "no fabricated numbers" rule, as a test.
 *
 * The brief for the redesign said: do not fabricate statistics, growth percentages or
 * business performance data. `loadConsoleOverview` returns null for a figure it could
 * not read, and `overviewMetrics` must then OMIT the card rather than print a zero.
 * These tests hold that line without a database.
 */

describe('overviewMetrics - omit rather than fabricate', () => {
  it('renders no cards at all when nothing could be read', () => {
    const empty: ConsoleOverview = {
      orders30d: null,
      venueCount: null,
      menuItemCount: null,
      salesKobo: null,
    };
    expect(overviewMetrics(empty)).toEqual([]);
  });

  it('never invents a zero for a figure that could not be read', () => {
    const mostlyUnreadable: ConsoleOverview = {
      orders30d: null,
      venueCount: 2,
      menuItemCount: null,
      salesKobo: null,
    };
    const metrics = overviewMetrics(mostlyUnreadable);
    expect(metrics.map((m) => m.key)).toEqual(['venues']);
    // No card claims "Orders: 0" - that is a claim the dashboard has no right to make.
    expect(metrics.some((m) => m.value === '0')).toBe(false);
  });

  it('shows a real zero when the count really is zero', () => {
    // A brand-new business genuinely has 0 orders. Omitting the card here would hide
    // information; the rule is about unreadable figures, not about small ones.
    const fresh: ConsoleOverview = {
      orders30d: 0,
      venueCount: 1,
      menuItemCount: 0,
      salesKobo: 0,
    };
    const metrics = overviewMetrics(fresh);
    expect(metrics.map((m) => m.key)).toEqual(['orders', 'venues', 'menuItems', 'sales']);
    expect(metrics[0]?.value).toBe('0');
    expect(metrics[3]?.value).toContain('0.00');
  });

  it('orders the cards orders, venues, menu items, sales', () => {
    const full: ConsoleOverview = {
      orders30d: 24,
      venueCount: 8,
      menuItemCount: 56,
      salesKobo: 14_875_000,
    };
    const keys = overviewMetrics(full).map((m) => m.key);
    expect(keys).toEqual(['orders', 'venues', 'menuItems', 'sales']);
  });

  it('formats sales from kobo to naira (integer arithmetic, no float)', () => {
    const metrics = overviewMetrics({
      orders30d: null,
      venueCount: null,
      menuItemCount: null,
      salesKobo: 14_875_000, // N148,750.00
    });
    expect(metrics[0]?.value).toBe('\u20a6148,750.00');
  });

  it('labels the time-windowed figures so the number is never ambiguous', () => {
    const metrics = overviewMetrics({
      orders30d: 24,
      venueCount: 8,
      menuItemCount: 56,
      salesKobo: 1_000_000,
    });
    const orders = metrics.find((m) => m.key === 'orders');
    const sales = metrics.find((m) => m.key === 'sales');
    expect(orders?.label).toContain('30 days');
    expect(sales?.label).toContain('30 days');
    // Venues and menu items are all-time counts, so they must NOT claim a window.
    expect(metrics.find((m) => m.key === 'venues')?.label).toBe('Venues');
    expect(metrics.find((m) => m.key === 'menuItems')?.label).toBe('Menu items');
  });

  it('has no trend indicator field - there is no historical series behind this screen', () => {
    // A "+12%" badge would need a comparison range the product does not compute. The
    // type does not offer the field, so no future edit can quietly add one.
    const metrics = overviewMetrics({
      orders30d: 1,
      venueCount: 1,
      menuItemCount: 1,
      salesKobo: 1,
    });
    for (const metric of metrics) {
      expect(Object.keys(metric).sort()).toEqual(['key', 'label', 'value']);
    }
  });
});

describe('overviewRange', () => {
  it('is a 30-day window ending today in the business timezone', () => {
    const range = overviewRange(new Date('2026-12-28T10:00:00Z'), 'Africa/Lagos');
    expect(range.to).toBe('2026-12-28');
    expect(range.from).toBe('2026-11-29');
  });
});
