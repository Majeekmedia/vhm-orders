import { describe, expect, it } from 'vitest';
import { koboToNairaInput, parseNairaToKobo } from './naira';

/**
 * This is the boundary where a typed price becomes a stored price. A factor-of-100
 * error here is the difference between a ₦2,500 meal and a ₦250,000 one, and it
 * would pass every other test in the project.
 */
describe('parseNairaToKobo — accepted formats', () => {
  it('parses a whole number of naira', () => {
    expect(parseNairaToKobo('2500')).toBe(250_000);
  });

  it('strips the naira symbol and thousands separators', () => {
    expect(parseNairaToKobo('₦2,500')).toBe(250_000);
    expect(parseNairaToKobo(' 2,500.00 ')).toBe(250_000);
  });

  it('parses kobo as a decimal', () => {
    expect(parseNairaToKobo('2500.50')).toBe(250_050);
  });

  it('treats a single decimal place as tens of kobo', () => {
    // "2.5" is ₦2.50 = 250 kobo, not 205 or 25.
    expect(parseNairaToKobo('2.5')).toBe(250);
  });

  it('parses zero, which is a valid free item', () => {
    expect(parseNairaToKobo('0')).toBe(0);
    expect(parseNairaToKobo('0.00')).toBe(0);
  });

  it('parses one kobo', () => {
    expect(parseNairaToKobo('0.01')).toBe(1);
  });
});

describe('parseNairaToKobo — refusals', () => {
  it('refuses more than two decimal places rather than rounding', () => {
    // Rounding would store a number the manager did not type.
    expect(parseNairaToKobo('2500.555')).toBeNull();
  });

  it('refuses empty and whitespace input', () => {
    expect(parseNairaToKobo('')).toBeNull();
    expect(parseNairaToKobo('   ')).toBeNull();
  });

  it('refuses a negative amount', () => {
    expect(parseNairaToKobo('-100')).toBeNull();
  });

  it('refuses text and mixed input', () => {
    for (const input of ['abc', '2abc', '1e5', '2 5 0 0', '2,5,0,0x']) {
      expect(parseNairaToKobo(input), input).toBeNull();
    }
  });

  it('refuses internal whitespace, which is ambiguous rather than a separator', () => {
    /*
     * Found by its own test. An earlier version stripped ALL whitespace, so
     * "2 5 0 0" parsed as ₦2,500 — and, worse, "2500 50" would have parsed as
     * ₦250,050 instead of ₦2,500.50. A space inside a number is a typo, not a
     * thousands separator, so it is refused rather than guessed at.
     */
    expect(parseNairaToKobo('2500 50')).toBeNull();
    expect(parseNairaToKobo('2 500')).toBeNull();
    // Surrounding whitespace is still fine.
    expect(parseNairaToKobo('  2500  ')).toBe(250_000);
  });

  it('refuses a lone decimal point', () => {
    expect(parseNairaToKobo('.')).toBeNull();
    expect(parseNairaToKobo('.50')).toBeNull();
  });

  it('refuses a value beyond the safe integer range', () => {
    expect(parseNairaToKobo('999999999999999999')).toBeNull();
  });
});

describe('koboToNairaInput', () => {
  it('renders kobo as a plain decimal for an input field', () => {
    // No symbol and no separator: those are characters the manager must delete.
    expect(koboToNairaInput(250_000)).toBe('2500.00');
    expect(koboToNairaInput(250_050)).toBe('2500.50');
    expect(koboToNairaInput(0)).toBe('0.00');
  });

  it('round-trips through the parser', () => {
    for (const kobo of [0, 1, 250, 250_000, 99_999_999]) {
      expect(parseNairaToKobo(koboToNairaInput(kobo))).toBe(kobo);
    }
  });

  it('returns empty for an invalid value rather than rendering nonsense', () => {
    expect(koboToNairaInput(-1)).toBe('');
    expect(koboToNairaInput(1.5)).toBe('');
  });
});
