import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BusinessInfo } from '@/app/t/parts/business-info';
import type { PublishedTheme } from '@/lib/published-branding';

const EMPTY: PublishedTheme = {
  tagline: '',
  primaryColor: '#0f172a',
  secondaryColor: '#334155',
  aboutText: '',
  openingHours: '',
  contactPhone: null,
  socialLinks: [],
};

const render = (theme: PublishedTheme) =>
  renderToStaticMarkup(createElement(BusinessInfo, { theme }));

describe('BusinessInfo (FR-007)', () => {
  it('renders nothing when the owner has not set any of the four fields', () => {
    expect(render(EMPTY)).toBe('');
  });

  it('renders the about text, opening hours, phone link and social links', () => {
    const html = render({
      ...EMPTY,
      aboutText: 'A family kitchen in Lagos.',
      openingHours: 'Mon-Sun 9am-10pm',
      contactPhone: '0803 123 4567',
      socialLinks: ['https://instagram.com/zema'],
    });

    expect(html).toContain('A family kitchen in Lagos.');
    expect(html).toContain('Mon-Sun 9am-10pm');
    expect(html).toContain('href="tel:08031234567"');
    expect(html).toContain('href="https://instagram.com/zema"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('keeps the leading + in an international tel: link', () => {
    const html = render({ ...EMPTY, contactPhone: '+234 803 123 4567' });
    expect(html).toContain('href="tel:+2348031234567"');
  });

  it('labels a social link by its host, not the whole URL', () => {
    const html = render({ ...EMPTY, socialLinks: ['https://www.instagram.com/zema'] });
    expect(html).toContain('>instagram.com<');
    expect(html).not.toContain('>https://www.instagram.com/zema<');
  });
});
