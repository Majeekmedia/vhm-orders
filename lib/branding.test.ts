import { describe, expect, it } from 'vitest';
import {
  ABOUT_TEXT_MAX,
  DEFAULT_BRANDING,
  MAX_COVER_IMAGES,
  MAX_SOCIAL_LINKS,
  OPENING_HOURS_MAX,
  contrastRatio,
  isSafeLogoUrl,
  isSafeSocialUrl,
  planPublish,
  readBranding,
  resolveMenuLayout,
  validateBranding,
} from './branding';

/**
 * Cover photos (FR-007).
 *
 * The cover is rendered as a BACKGROUND on the customer page, which makes it the most
 * dangerous value an owner can set: a hostile one is not an odd-looking image, it is a
 * way to load someone else's CSS or script into every guest's browser. These tests exist
 * because "the owner would not do that" is not a security control.
 */
describe('branding - cover photos', () => {
  const valid = {
    primaryColor: '#0f172a',
    secondaryColor: '#334155',
    tagline: '',
    logoUrl: '',
    menuLayout: 'grid',
  };

  it('accepts https and root-relative addresses', () => {
    const result = validateBranding({
      ...valid,
      coverImageUrls: 'https://images.example.com/room.jpg\n/hero-2.png',
    });

    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.value.coverImageUrl).toBe('https://images.example.com/room.jpg');
    expect(result.value.coverImageUrls).toEqual(['/hero-2.png']);
  });

  it('rejects a javascript: address', () => {
    const result = validateBranding({
      ...valid,
      coverImageUrls: 'javascript:alert(document.cookie)',
    });

    expect(result.valid).toBe(false);
    expect(result.errors['coverImageUrls']).toBeTruthy();
  });

  it('rejects a data: URL, which can carry an SVG with script in it', () => {
    const result = validateBranding({
      ...valid,
      coverImageUrls: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
    });

    expect(result.valid).toBe(false);
  });

  it('rejects a protocol-relative //host address, which is external in disguise', () => {
    const result = validateBranding({ ...valid, coverImageUrls: '//evil.test/a.jpg' });

    expect(result.valid).toBe(false);
  });

  it('names the first bad entry so the owner knows which line to fix', () => {
    const result = validateBranding({
      ...valid,
      coverImageUrls: 'https://ok.test/a.jpg\nbad-value\nhttps://ok.test/b.jpg',
    });

    expect(result.valid).toBe(false);
    expect(result.errors['coverImageUrls']).toContain('bad-value');
  });

  it(`refuses more than ${MAX_COVER_IMAGES} photos`, () => {
    const many = Array.from({ length: MAX_COVER_IMAGES + 1 }, (_, i) => `https://x.test/${i}.jpg`);
    const result = validateBranding({ ...valid, coverImageUrls: many.join('\n') });

    expect(result.valid).toBe(false);
    expect(result.errors['coverImageUrls']).toContain(String(MAX_COVER_IMAGES));
  });

  it('drops blank lines rather than reporting them as errors', () => {
    const result = validateBranding({
      ...valid,
      coverImageUrls: '\nhttps://ok.test/a.jpg\n\n',
    });

    expect(result.valid, 'a trailing newline is not a mistake').toBe(true);
    expect(result.value.coverImageUrl).toBe('https://ok.test/a.jpg');
  });

  it('an empty list means no hero photo, not an error', () => {
    const result = validateBranding({ ...valid, coverImageUrls: '' });

    expect(result.valid).toBe(true);
    expect(result.value.coverImageUrl).toBeNull();
    expect(result.value.coverImageUrls).toEqual([]);
  });

  it('reads cover columns back into a complete draft', () => {
    const draft = readBranding({
      primaryColor: '#0f172a',
      secondaryColor: '#334155',
      coverImageUrl: 'https://ok.test/cover.jpg',
      coverImageUrls: ['https://ok.test/2.jpg', 'javascript:alert(1)'],
    });

    expect(draft.coverImageUrl).toBe('https://ok.test/cover.jpg');
    // The hostile entry is dropped on read, so a bad row from older code cannot render.
    expect(draft.coverImageUrls).toEqual(['https://ok.test/2.jpg']);
  });

  it('a missing cover reads as null, not undefined', () => {
    const draft = readBranding({ primaryColor: '#0f172a', secondaryColor: '#334155' });

    expect(draft.coverImageUrl).toBeNull();
    expect(draft.coverImageUrls).toEqual([]);
  });
});

/**
 * The four fields FR-007 names that were missing: about text, opening hours,
 * contact phone and social links.
 */
describe('branding - about, hours, phone and social links (FR-007)', () => {
  const valid = {
    primaryColor: '#0f172a',
    secondaryColor: '#334155',
    tagline: '',
    logoUrl: '',
    menuLayout: 'grid',
  };

  it('accepts the four fields when filled in', () => {
    const result = validateBranding({
      ...valid,
      aboutText: 'A family kitchen serving Lagos since 1998.',
      openingHours: 'Mon-Thu 9am-10pm\nFri-Sun 9am-11pm',
      contactPhone: '0803 123 4567',
      socialLinks: 'https://instagram.com/zema\nhttps://x.com/zema',
    });

    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.value.aboutText).toBe('A family kitchen serving Lagos since 1998.');
    expect(result.value.openingHours).toContain('Fri-Sun');
    expect(result.value.contactPhone).toBe('0803 123 4567');
    expect(result.value.socialLinks).toEqual([
      'https://instagram.com/zema',
      'https://x.com/zema',
    ]);
  });

  it('treats all four as optional - a blank theme is still publishable', () => {
    const result = validateBranding({ ...valid });

    expect(result.valid).toBe(true);
    expect(result.value.aboutText).toBe('');
    expect(result.value.openingHours).toBe('');
    expect(result.value.contactPhone).toBeNull();
    expect(result.value.socialLinks).toEqual([]);
  });

  it('caps about text and opening hours length', () => {
    expect(validateBranding({ ...valid, aboutText: 'x'.repeat(ABOUT_TEXT_MAX + 1) }).errors['aboutText']).toBeTruthy();
    expect(
      validateBranding({ ...valid, openingHours: 'x'.repeat(OPENING_HOURS_MAX + 1) }).errors['openingHours'],
    ).toBeTruthy();
  });

  it('rejects a contact phone that is not a phone number', () => {
    expect(validateBranding({ ...valid, contactPhone: 'call us' }).errors['contactPhone']).toBeTruthy();
    expect(validateBranding({ ...valid, contactPhone: '123' }).errors['contactPhone']).toBeTruthy();
  });

  it('accepts a phone with +, spaces and dashes', () => {
    for (const phone of ['+234 803 123 4567', '0803-123-4567', '(0803) 123 4567']) {
      expect(validateBranding({ ...valid, contactPhone: phone }).valid, phone).toBe(true);
    }
  });

  it('rejects social links that are not full https addresses', () => {
    for (const link of ['http://instagram.com/zema', 'instagram.com/zema', 'javascript:alert(1)', '/social']) {
      expect(isSafeSocialUrl(link), link).toBe(false);
      expect(validateBranding({ ...valid, socialLinks: link }).errors['socialLinks'], link).toBeTruthy();
    }
  });

  it('accepts https social links and drops blank lines', () => {
    const result = validateBranding({
      ...valid,
      socialLinks: '\nhttps://instagram.com/zema\n\nhttps://facebook.com/zema\n',
    });

    expect(result.valid).toBe(true);
    expect(result.value.socialLinks).toEqual([
      'https://instagram.com/zema',
      'https://facebook.com/zema',
    ]);
  });

  it(`refuses more than ${MAX_SOCIAL_LINKS} social links`, () => {
    const many = Array.from({ length: MAX_SOCIAL_LINKS + 1 }, (_, i) => `https://x.test/${i}`);
    const result = validateBranding({ ...valid, socialLinks: many.join('\n') });
    expect(result.errors['socialLinks']).toBeTruthy();
  });

  it('reads the four fields back safely, dropping a hostile social link', () => {
    const draft = readBranding({
      aboutText: 'Hello',
      openingHours: '9-5',
      contactPhone: '0803 123 4567',
      socialLinks: ['https://instagram.com/zema', 'javascript:alert(1)', 42],
    });

    expect(draft.aboutText).toBe('Hello');
    expect(draft.openingHours).toBe('9-5');
    expect(draft.contactPhone).toBe('0803 123 4567');
    expect(draft.socialLinks).toEqual(['https://instagram.com/zema']);
  });

  it('reads an unusable stored phone as null, not as text', () => {
    expect(readBranding({ contactPhone: 'call me' }).contactPhone).toBeNull();
  });

  it('truncates an over-long stored about text rather than rendering all of it', () => {
    const draft = readBranding({ aboutText: 'x'.repeat(ABOUT_TEXT_MAX + 500) });
    expect(draft.aboutText.length).toBe(ABOUT_TEXT_MAX);
  });
});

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

describe('branding — menu layout (FR-008)', () => {
  it('defaults to text-only list, the layout for menus without photos', () => {
    // Client decision 2026-12-24: list is the default and carries no photos, because
    // many restaurants and bars never upload dish photos.
    expect(DEFAULT_BRANDING.menuLayout).toBe('list');
    expect(readBranding({}).menuLayout).toBe('list');
  });

  it('accepts the two layouts: grid and list', () => {
    for (const layout of ['grid', 'list']) {
      const result = validateBranding({
        primaryColor: '#000000',
        secondaryColor: '#ffffff',
        menuLayout: layout,
      });
      expect(result.valid, layout).toBe(true);
      expect(result.value.menuLayout).toBe(layout);
    }
  });

  it('maps the removed gallery value (and its older name featured) to grid', () => {
    for (const removed of ['gallery', 'featured']) {
      const result = validateBranding({
        primaryColor: '#000000',
        secondaryColor: '#ffffff',
        menuLayout: removed,
      });
      expect(result.valid, removed).toBe(true);
      expect(result.value.menuLayout).toBe('grid');
      expect(readBranding({ menuLayout: removed }).menuLayout).toBe('grid');
    }
  });

  it('rejects a layout that does not exist', () => {
    const result = validateBranding({
      primaryColor: '#000000',
      secondaryColor: '#ffffff',
      menuLayout: 'masonry',
    });
    expect(result.errors['menuLayout']).toBeTruthy();
  });

  it('uses the business layout when a venue sets no override', () => {
    expect(resolveMenuLayout('grid', null)).toBe('grid');
    expect(resolveMenuLayout('list', {})).toBe('list');
    expect(resolveMenuLayout('list', { menuLayout: 'not-a-layout' })).toBe('list');
  });

  it('lets a venue override the business layout', () => {
    expect(resolveMenuLayout('grid', { menuLayout: 'list' })).toBe('list');
    expect(resolveMenuLayout('list', { menuLayout: 'grid' })).toBe('grid');
    // A stored override naming the removed gallery layout resolves forward to grid.
    expect(resolveMenuLayout('list', { menuLayout: 'gallery' })).toBe('grid');
    expect(resolveMenuLayout('list', { menuLayout: 'featured' })).toBe('grid');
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
