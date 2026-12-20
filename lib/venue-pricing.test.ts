import { describe, expect, it } from 'vitest';
import {
  decideVenueItemWrite,
  parsePriceOverrideNaira,
  PRICE_OVERRIDE_MAX_KOBO,
} from './venue-pricing';

describe('decideVenueItemWrite (FR-013)', () => {
  it('deletes the row when the item is offered at the business price', () => {
    expect(decideVenueItemWrite({ offered: true, priceOverrideKobo: null })).toEqual({
      kind: 'delete',
    });
  });

  it('writes an explicit exclusion when the item is not offered', () => {
    expect(decideVenueItemWrite({ offered: false, priceOverrideKobo: null })).toEqual({
      kind: 'upsert',
      isAvailable: false,
      priceOverrideKobo: null,
    });
  });

  it('writes an exclusion even if a price override was set before it was excluded', () => {
    expect(decideVenueItemWrite({ offered: false, priceOverrideKobo: 50_000 })).toEqual({
      kind: 'upsert',
      isAvailable: false,
      priceOverrideKobo: null,
    });
  });

  it('upserts a price override when the item is offered at a venue price', () => {
    expect(decideVenueItemWrite({ offered: true, priceOverrideKobo: 250_000 })).toEqual({
      kind: 'upsert',
      isAvailable: true,
      priceOverrideKobo: 250_000,
    });
  });
});

describe('parsePriceOverrideNaira', () => {
  it('treats a blank input as no override', () => {
    expect(parsePriceOverrideNaira('')).toEqual({ value: null, error: null });
    expect(parsePriceOverrideNaira('   ')).toEqual({ value: null, error: null });
  });

  it('parses a naira price to kobo', () => {
    expect(parsePriceOverrideNaira('2500')).toEqual({ value: 250_000, error: null });
    expect(parsePriceOverrideNaira('2,500.50')).toEqual({ value: 250_050, error: null });
  });

  it('refuses a non-numeric value', () => {
    expect(parsePriceOverrideNaira('free').error).toBeTruthy();
  });

  it('refuses more than two decimal places rather than rounding', () => {
    expect(parsePriceOverrideNaira('2500.555').error).toBeTruthy();
  });

  it('refuses zero and negative prices', () => {
    expect(parsePriceOverrideNaira('0').error).toBeTruthy();
    expect(parsePriceOverrideNaira('-500').error).toBeTruthy();
  });

  it('refuses an implausibly large price', () => {
    const tooHigh = String((PRICE_OVERRIDE_MAX_KOBO + 1) / 100);
    expect(parsePriceOverrideNaira(tooHigh).error).toBeTruthy();
  });
});
