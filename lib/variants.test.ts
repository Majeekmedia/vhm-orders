import { describe, expect, it } from 'vitest';
import {
  nextDefaultAfterDelete,
  parseVariantDeltaToKobo,
  validateVariantInput,
  VARIANT_DELTA_MAX,
  VARIANT_NAME_MAX,
} from './variants';

describe('variants validation (FR-011)', () => {
  const base = { name: 'Half', priceDeltaKobo: 0, siblingNames: [] as string[] };

  it('accepts a named variant with a zero delta', () => {
    expect(validateVariantInput(base).valid).toBe(true);
  });

  it('refuses a blank or over-long name', () => {
    expect(validateVariantInput({ ...base, name: '   ' }).errors['name']).toBeTruthy();
    expect(
      validateVariantInput({ ...base, name: 'x'.repeat(VARIANT_NAME_MAX + 1) }).errors['name'],
    ).toBeTruthy();
  });

  it('refuses a duplicate name on the same item, case-insensitively', () => {
    expect(
      validateVariantInput({ ...base, name: 'half', siblingNames: ['Half'] }).errors['name'],
    ).toBeTruthy();
  });

  it('refuses an unparseable delta', () => {
    expect(validateVariantInput({ ...base, priceDeltaKobo: null }).errors['priceDelta']).toBeTruthy();
  });

  it('refuses an implausibly large delta', () => {
    expect(
      validateVariantInput({ ...base, priceDeltaKobo: VARIANT_DELTA_MAX + 1 }).errors['priceDelta'],
    ).toBeTruthy();
  });

  it('accepts a negative delta (a half portion cheaper than the base)', () => {
    expect(validateVariantInput({ ...base, priceDeltaKobo: -50_000 }).valid).toBe(true);
  });
});

describe('parseVariantDeltaToKobo', () => {
  it('parses a plain naira delta', () => {
    expect(parseVariantDeltaToKobo('1500')).toBe(150_000);
  });

  it('parses a negative delta', () => {
    expect(parseVariantDeltaToKobo('-250.50')).toBe(-25_050);
  });

  it('parses zero', () => {
    expect(parseVariantDeltaToKobo('0')).toBe(0);
  });

  it('refuses more than two decimal places rather than rounding', () => {
    expect(parseVariantDeltaToKobo('1500.555')).toBeNull();
  });

  it('refuses non-numeric and double-signed input', () => {
    expect(parseVariantDeltaToKobo('abc')).toBeNull();
    expect(parseVariantDeltaToKobo('--500')).toBeNull();
    expect(parseVariantDeltaToKobo('')).toBeNull();
  });
});

describe('nextDefaultAfterDelete', () => {
  it('returns null when no variants remain', () => {
    expect(nextDefaultAfterDelete([])).toBeNull();
  });

  it('keeps an existing default', () => {
    expect(
      nextDefaultAfterDelete([
        { id: 'a', isDefault: false, sortOrder: 0 },
        { id: 'b', isDefault: true, sortOrder: 1 },
      ]),
    ).toBe('b');
  });

  it('promotes the first remaining by sort order when no default survives', () => {
    expect(
      nextDefaultAfterDelete([
        { id: 'z', isDefault: false, sortOrder: 2 },
        { id: 'a', isDefault: false, sortOrder: 0 },
      ]),
    ).toBe('a');
  });
});
