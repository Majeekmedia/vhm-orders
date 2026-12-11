import { describe, expect, it } from 'vitest';
import {
  RESERVED_SLUGS,
  SLUG_MAX_LENGTH,
  isReservedSlug,
  suggestSlug,
  validateSlug,
} from './slug';

describe('validateSlug — accepts', () => {
  it.each(['zema', 'joes-bar', 'bar21', 'a1b', 'the-village-headmaster'])('accepts %s', (slug) => {
    expect(validateSlug(slug).valid).toBe(true);
  });

  it('accepts a slug exactly at the minimum length', () => {
    expect(validateSlug('abc').valid).toBe(true);
  });

  it('accepts a slug exactly at the maximum length', () => {
    expect(validateSlug('a'.repeat(SLUG_MAX_LENGTH)).valid).toBe(true);
  });

  it('trims surrounding whitespace', () => {
    expect(validateSlug('  zema  ').valid).toBe(true);
  });
});

describe('validateSlug — rejects, with a usable reason', () => {
  const cases: [string, string][] = [
    ['', 'empty'],
    ['   ', 'empty'],
    ['ab', 'too-short'],
    ['a'.repeat(SLUG_MAX_LENGTH + 1), 'too-long'],
    ['Zema', 'invalid-characters'],
    ['joes bar', 'invalid-characters'],
    ['joe_bar', 'invalid-characters'],
    ["joe's", 'invalid-characters'],
    ['joe.bar', 'invalid-characters'],
    ['café', 'invalid-characters'],
    ['-zema', 'leading-or-trailing-hyphen'],
    ['zema-', 'leading-or-trailing-hyphen'],
    ['ze--ma', 'consecutive-hyphens'],
    ['123', 'numeric-only'],
    ['2024', 'numeric-only'],
  ];

  it.each(cases)('rejects %j as %s', (input, reason) => {
    const result = validateSlug(input);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe(reason);
    expect(result.message).toBeTruthy();
  });

  it('rejects every reserved slug', () => {
    for (const slug of RESERVED_SLUGS) {
      const result = validateSlug(slug);
      expect(result.valid, `${slug} should be rejected`).toBe(false);
      // `api` etc. are reserved; the reason must be `reserved`, not something else.
      if (slug.length >= 3 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && /[a-z]/.test(slug)) {
        expect(result.reason, `${slug} reason`).toBe('reserved');
      }
    }
  });

  it('rejects the property platform name', () => {
    expect(validateSlug('community').reason).toBe('reserved');
  });
});

describe('isReservedSlug', () => {
  it('is case-insensitive', () => {
    expect(isReservedSlug('COMMUNITY')).toBe(true);
    expect(isReservedSlug('Community')).toBe(true);
  });

  it('does not flag a normal slug', () => {
    expect(isReservedSlug('zema')).toBe(false);
  });

  it('tolerates surrounding whitespace', () => {
    expect(isReservedSlug('  admin  ')).toBe(true);
  });
});

describe('suggestSlug', () => {
  it('converts a plain name', () => {
    expect(suggestSlug('Zema Global')).toBe('zema-global');
  });

  it('strips apostrophes rather than turning them into hyphens', () => {
    expect(suggestSlug("Joe's Bar")).toBe('joes-bar');
    expect(suggestSlug('Joe’s Bar')).toBe('joes-bar');
  });

  it('strips accents so the result is a valid DNS label', () => {
    expect(suggestSlug('Café Royal')).toBe('cafe-royal');
  });

  it('collapses runs of punctuation into a single hyphen', () => {
    expect(suggestSlug('Bar && Grill')).toBe('bar-grill');
  });

  it('trims leading and trailing separators', () => {
    expect(suggestSlug('  ...Zema...  ')).toBe('zema');
  });

  it('respects the maximum length without leaving a trailing hyphen', () => {
    const long = suggestSlug('a'.repeat(30) + ' ' + 'b'.repeat(30));
    expect(long.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(long.endsWith('-')).toBe(false);
  });

  it('produces a suggestion that itself validates, for ordinary names', () => {
    for (const name of ['Zema Global', "Joe's Bar", 'Café Royal', 'The Bar & Grill']) {
      expect(validateSlug(suggestSlug(name)).valid, `${name} -> ${suggestSlug(name)}`).toBe(true);
    }
  });

  it('rejects a purely numeric name, leaving the UI to ask for something else', () => {
    // "247" would produce "247", which fails the numeric-only rule because it is
    // indistinguishable from an ID.
    expect(suggestSlug('247')).toBe('247');
    expect(validateSlug(suggestSlug('247')).valid).toBe(false);
    expect(validateSlug(suggestSlug('247')).reason).toBe('numeric-only');
  });

  it('accepts a hyphenated numeric name, because it is not confusable with an ID', () => {
    // "24/7 Bar" is a real business name. The slash becomes a hyphen, and
    // "24-7" is a perfectly good DNS label — the numeric-only rule exists to stop
    // IDs being guessable, and a hyphen breaks that resemblance.
    expect(suggestSlug('24/7')).toBe('24-7');
    expect(validateSlug('24-7').valid).toBe(true);
  });

  it('produces an invalid suggestion for a reserved name, so the UI must ask', () => {
    expect(validateSlug(suggestSlug('Community')).valid).toBe(false);
  });
});
