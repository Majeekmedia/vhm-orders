import { describe, expect, it } from 'vitest';
import { hasBusinessInfo, readPublishedTheme } from './published-branding';

describe('readPublishedTheme (FR-007 customer site)', () => {
  it('reads valid colours and the four content fields', () => {
    const theme = readPublishedTheme({
      primaryColor: '#0f172a',
      secondaryColor: '#334155',
      tagline: 'Fresh daily',
      aboutText: 'A family kitchen.',
      openingHours: 'Mon-Sun 9am-10pm',
      contactPhone: '0803 123 4567',
      socialLinks: ['https://instagram.com/zema'],
    });

    expect(theme.primaryColor).toBe('#0f172a');
    expect(theme.tagline).toBe('Fresh daily');
    expect(theme.aboutText).toBe('A family kitchen.');
    expect(theme.openingHours).toBe('Mon-Sun 9am-10pm');
    expect(theme.contactPhone).toBe('0803 123 4567');
    expect(theme.socialLinks).toEqual(['https://instagram.com/zema']);
  });

  it('falls back to default colours and empty content for a null theme', () => {
    const theme = readPublishedTheme(null);
    expect(theme.primaryColor).toBe('#0f172a');
    expect(theme.aboutText).toBe('');
    expect(theme.contactPhone).toBeNull();
    expect(theme.socialLinks).toEqual([]);
    expect(hasBusinessInfo(theme)).toBe(false);
  });

  it('drops an unsafe social link and a non-https one before they reach a page', () => {
    const theme = readPublishedTheme({
      socialLinks: [
        'https://instagram.com/zema',
        'javascript:alert(1)',
        'http://x.test/zema',
        'https://x.com/zema',
      ],
    });
    expect(theme.socialLinks).toEqual(['https://instagram.com/zema', 'https://x.com/zema']);
  });

  it('treats an unusable phone as null rather than rendering it as a tel: link', () => {
    expect(readPublishedTheme({ contactPhone: 'call the kitchen' }).contactPhone).toBeNull();
  });

  it('reports whether there is anything to show in the info block', () => {
    expect(hasBusinessInfo(readPublishedTheme({ aboutText: 'Hello' }))).toBe(true);
    expect(hasBusinessInfo(readPublishedTheme({ openingHours: '9-5' }))).toBe(true);
    expect(hasBusinessInfo(readPublishedTheme({ contactPhone: '0803 123 4567' }))).toBe(true);
    expect(hasBusinessInfo(readPublishedTheme({ socialLinks: ['https://x.com/z'] }))).toBe(true);
    expect(hasBusinessInfo(readPublishedTheme({ tagline: 'only a tagline' }))).toBe(false);
  });
});
