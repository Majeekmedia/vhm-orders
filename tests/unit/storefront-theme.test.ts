/**
 * The customer storefront theme engine.
 *
 * These tests pin the rules that keep a white-label menu readable, because every one of
 * them was chosen to stop a specific failure:
 *
 *   - a pale brand colour must not produce white text on it
 *   - muted text must stay readable on cream, whatever the brand colour is
 *   - the chip must be a quiet version of the BRAND, not a fixed grey
 *   - an invalid colour from the database must never reach CSS
 */

import { describe, expect, it } from 'vitest';
import {
  buildStorefrontTheme,
  contrastRatio,
  readableOn,
  relativeLuminance,
  themeToCssVars,
  isSafeImageUrl,
} from '@/lib/storefront-theme';

const BASE = {
  primaryColor: '#3c3e1a',
  secondaryColor: '#d35b34',
  coverImageUrl: null,
  coverImageUrls: [],
} as const;

describe('storefront theme', () => {
  it('reads as the reference palette', () => {
    const theme = buildStorefrontTheme({ ...BASE });

    expect(theme.primary).toBe('#3c3e1a');
    expect(theme.accent).toBe('#d35b34');
    expect(theme.canvas).toBe('#f8f3eb');
    expect(theme.surface).toBe('#f7f2e8');
    expect(theme.text).toBe('#1e160c');
  });

  it('keeps body text at AAA contrast on the cream page', () => {
    const theme = buildStorefrontTheme({ ...BASE });
    // The reference measured 16.2:1; anything at 7:1 or better clears AAA.
    expect(contrastRatio(theme.text, theme.canvas)).toBeGreaterThan(7);
  });

  it('keeps muted text readable on cream for a pale brand colour', () => {
    /*
     * The regression this guards: muted text used to be the brand colour darkened, so a
     * pale yellow brand produced a mid-yellow that failed AA on cream. Deriving it from
     * the ink instead fixes it for every brand colour.
     */
    const theme = buildStorefrontTheme({
      primaryColor: '#f5e28b',
      secondaryColor: '#d35b34',
      coverImageUrl: null,
      coverImageUrls: [],
    });

    expect(contrastRatio(theme.textMuted, theme.canvas)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps muted text readable for a very dark brand colour too', () => {
    const theme = buildStorefrontTheme({
      primaryColor: '#050505',
      secondaryColor: '#d35b34',
      coverImageUrl: null,
      coverImageUrls: [],
    });

    expect(contrastRatio(theme.textMuted, theme.canvas)).toBeGreaterThanOrEqual(4.5);
  });

  it('picks a readable label colour for the primary', () => {
    const dark = buildStorefrontTheme({ ...BASE });
    const light = buildStorefrontTheme({
      primaryColor: '#f5e28b',
      secondaryColor: '#d35b34',
      coverImageUrl: null,
      coverImageUrls: [],
    });

    expect(contrastRatio(dark.onPrimary, dark.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light.onPrimary, light.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('derives the chip from the brand colour, not from a fixed grey', () => {
    const olive = buildStorefrontTheme({ ...BASE });
    const purple = buildStorefrontTheme({
      primaryColor: '#5b2a86',
      secondaryColor: '#d35b34',
      coverImageUrl: null,
      coverImageUrls: [],
    });

    expect(olive.chip).not.toBe(purple.chip);
    // Ink on the chip must still read: the chip is a pale surface, not a dark one.
    expect(contrastRatio(olive.text, olive.chip)).toBeGreaterThan(7);
  });

  it('accepts surface overrides but refuses anything that is not a hex colour', () => {
    const overridden = buildStorefrontTheme({
      ...BASE,
      canvas: '#ffffff',
      surface: '#fafafa',
      text: '#111111',
    });
    expect(overridden.canvas).toBe('#ffffff');
    expect(overridden.surface).toBe('#fafafa');
    expect(overridden.text).toBe('#111111');

    const rejected = buildStorefrontTheme({
      ...BASE,
      canvas: 'red; background: url(javascript:alert(1))',
      surface: '#fff',
    });
    // Falls back to the defaults rather than passing the junk through to CSS.
    expect(rejected.canvas).toBe('#f8f3eb');
    expect(rejected.surface).toBe('#f7f2e8');
  });

  it('falls back to a sane palette when the business published no valid colours', () => {
    const theme = buildStorefrontTheme({
      primaryColor: 'not-a-colour',
      secondaryColor: 'also-not-a-colour',
      coverImageUrl: null,
      coverImageUrls: [],
    });

    expect(theme.primary).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme.accent).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('de-duplicates and orders the hero slides, cover first', () => {
    const theme = buildStorefrontTheme({
      ...BASE,
      coverImageUrl: 'https://example.test/a.jpg',
      coverImageUrls: ['https://example.test/b.jpg', 'https://example.test/a.jpg'],
    });

    expect(theme.heroImages).toEqual([
      'https://example.test/a.jpg',
      'https://example.test/b.jpg',
    ]);
  });

  it('drops a hero url that is not https or root-relative', () => {
    const theme = buildStorefrontTheme({
      ...BASE,
      coverImageUrl: 'javascript:alert(1)',
      coverImageUrls: ['data:image/png;base64,AAAA', '/local.jpg'],
    });

    expect(theme.heroImages).toEqual(['/local.jpg']);
  });

  it('emits every token the surface uses as a CSS custom property', () => {
    const vars = themeToCssVars(buildStorefrontTheme({ ...BASE }));

    for (const name of [
      '--sf-primary',
      '--sf-accent',
      '--sf-on-primary',
      '--sf-tint',
      '--sf-chip',
      '--sf-border',
      '--sf-canvas',
      '--sf-surface',
      '--sf-text',
      '--sf-text-muted',
    ]) {
      expect(vars[name as keyof typeof vars]).toBeTruthy();
    }
  });

  it('readableOn picks the higher-contrast of white and the ink', () => {
    expect(readableOn('#000000')).toBe('#ffffff');
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
  });

  it('isSafeImageUrl rejects a javascript: scheme', () => {
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeImageUrl('https://example.test/a.jpg')).toBe(true);
    expect(isSafeImageUrl('/a.jpg')).toBe(true);
  });
});
