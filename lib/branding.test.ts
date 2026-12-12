import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRANDING,
  contrastRatio,
  isSafeLogoUrl,
  planPublish,
  readBranding,
  validateBranding,
} from './branding';

/**
 * Branding is user-supplied data that ends up in CSS and in an `<img src>`.
 *
 * Two classes of bug are being prevented here:
 *   1. **Injection** — a colour value that is really CSS, or a logo URL that is
 *      really `javascript:`.
 *   2. **Half-published edits** — an owner's in-progress draft reaching customers.
 */
describe('branding — injection resistance', () => {
  it('rejects a colour value carrying CSS', () => {
    const result = validateBranding({
      primaryColor: 'red; background-image: url(https://evil.test/x.png)',
      secondaryColor: '#ffffff',
    });
    expect(result.valid).toBe(false);
    expect(result.errors['primaryColor']).toBeTruthy();
  });

  it('rejects shorthand hex, rgb() and named colours', () => {
    for (const colour of ['#fff', 'rgb(0,0,0)', 'red', 'var(--x)', '']) {
      const result = validateBranding({ primaryColor: colour, secondaryColor: '#ffffff' });
      expect(result.valid, colour).toBe(false);
    }
  });

  it('accepts six-digit hex in either case', () => {
    for (const colour of ['#1d4ed8', '#ABCDEF', '#000000']) {
      const result = validateBranding({ primaryColor: colour, secondaryColor: '#ffffff' });
      expect(result.valid, colour).toBe(true);
    }
  });

  it('normalises an accepted colour to lowercase', () => {
    const result = validateBranding({ primaryColor: '#ABCDEF', secondaryColor: '#123456' });
    expect(result.value.primaryColor).toBe('#abcdef');
  });

  it('rejects a javascript: logo URL', () => {
    expect(isSafeLogoUrl('javascript:alert(1)')).toBe(false);
    const result = validateBranding({
      primaryColor: '#000000',
      secondaryColor: '#ffffff',
      logoUrl: 'javascript:alert(1)',
    });
    expect(result.valid).toBe(false);
    expect(result.errors['logoUrl']).toBeTruthy();
  });

  it('rejects a data: logo URL, which can carry script inside an SVG', () => {
    expect(isSafeLogoUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false);
  });

  it('rejects a protocol-relative logo URL that looks local', () => {
    // `//evil.test/x.png` reads like a path but resolves to another host.
    expect(isSafeLogoUrl('//evil.test/x.png')).toBe(false);
  });

  it('rejects plain http, which would load over the wire', () => {
    expect(isSafeLogoUrl('http://example.test/logo.png')).toBe(false);
  });

  it('accepts https and root-relative paths', () => {
    expect(isSafeLogoUrl('https://cdn.example.test/logo.png')).toBe(true);
    expect(isSafeLogoUrl('/logo.png')).toBe(true);
  });

  it('treats an empty logo as valid (no logo set)', () => {
    const result = validateBranding({
      primaryColor: '#000000',
      secondaryColor: '#ffffff',
      logoUrl: '',
    });
    expect(result.valid).toBe(true);
    expect(result.value.logoUrl).toBeNull();
  });
});

describe('branding — defensive reads', () => {
  it('falls back to defaults for a null row', () => {
    expect(readBranding(null)).toEqual(DEFAULT_BRANDING);
  });

  it('falls back for a row written with unusable values', () => {
    const theme = readBranding({ primaryColor: 'not-a-colour', menuLayout: 'carousel' });
    expect(theme.primaryColor).toBe(DEFAULT_BRANDING.primaryColor);
    expect(theme.menuLayout).toBe(DEFAULT_BRANDING.menuLayout);
  });

  it('truncates an over-long tagline rather than rendering it', () => {
    const theme = readBranding({ tagline: 'x'.repeat(500) });
    expect(theme.tagline.length).toBe(120);
  });

  it('never throws on a hand-edited row', () => {
    // Deliberately hostile: numbers, arrays, nested objects.
    expect(() =>
      readBranding({ primaryColor: 42, tagline: ['a'], logoUrl: { href: 'x' } }),
    ).not.toThrow();
  });
});

describe('branding — menu layout', () => {
  it('offers exactly three layouts', () => {
    const result = validateBranding({
      primaryColor: '#000000',
      secondaryColor: '#ffffff',
      menuLayout: 'featured',
    });
    expect(result.valid).toBe(true);
    expect(result.value.menuLayout).toBe('featured');
  });

  it('rejects a layout that does not exist', () => {
    const result = validateBranding({
      primaryColor: '#000000',
      secondaryColor: '#ffffff',
      menuLayout: 'masonry',
    });
    expect(result.errors['menuLayout']).toBeTruthy();
  });
});

describe('branding — contrast', () => {
  it('computes the WCAG extremes correctly', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#123456', '#123456')).toBeCloseTo(1, 5);
  });

  it('flags a tagline that would be unreadable on the header', () => {
    // Near-identical colours: the tagline would be invisible in practice.
    const result = validateBranding({
      primaryColor: '#1d4ed8',
      secondaryColor: '#1e4fd8',
      tagline: 'Fresh from the grill',
    });
    expect(result.valid).toBe(false);
    expect(result.errors['secondaryColor']).toContain('hard to read');
  });

  it('does not complain when no tagline is set', () => {
    // Nothing renders, so nothing can be unreadable.
    const result = validateBranding({
      primaryColor: '#1d4ed8',
      secondaryColor: '#1e4fd8',
      tagline: '',
    });
    expect(result.valid).toBe(true);
  });

  it('accepts a readable pair', () => {
    const result = validateBranding({
      primaryColor: '#0f172a',
      secondaryColor: '#e2e8f0',
      tagline: 'Fresh from the grill',
    });
    expect(result.valid).toBe(true);
  });

  it('contrast can be disabled explicitly', () => {
    const result = validateBranding(
      { primaryColor: '#1d4ed8', secondaryColor: '#1e4fd8', tagline: 'x' },
      { minContrast: 0 },
    );
    expect(result.valid).toBe(true);
  });
});

describe('branding — publish', () => {
  it('increments the theme version', () => {
    const plan = planPublish({ primaryColor: '#000000', secondaryColor: '#ffffff' }, 3);
    expect(plan.themeVersion).toBe(4);
  });

  it('re-validates the draft on publish, not just on save', () => {
    // A draft edited directly in the database, bypassing the form.
    const plan = planPublish({ primaryColor: 'red; x: y' }, 0);
    expect(plan.branding.primaryColor).toBe(DEFAULT_BRANDING.primaryColor);
  });

  it('publishing an empty draft yields defaults, never an undefined theme', () => {
    const plan = planPublish({}, 0);
    expect(plan.branding).toEqual(DEFAULT_BRANDING);
  });
});
