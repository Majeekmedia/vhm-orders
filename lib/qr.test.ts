/**
 * QR rendering (FR-015).
 *
 * The thing worth asserting is that the sticker actually encodes the URL it is given and
 * that the output is self-contained SVG — a broken or empty QR is a bug a man with a
 * printer finds much later.
 */

import { describe, expect, it } from 'vitest';
import { qrSvg } from './qr';

const URL_UNDER_TEST = 'https://order.vhm.ng/zema/t/0123456789abcdef0123456789abcdef';

describe('qrSvg', () => {
  it('returns a standalone SVG with a white background and dark modules', () => {
    const svg = qrSvg(URL_UNDER_TEST);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('fill="#ffffff"');
    // Many module rects, so it genuinely drew a code rather than an empty box.
    expect((svg.match(/<rect/g) ?? []).length).toBeGreaterThan(50);
  });

  it('uses a different pattern for a different URL', () => {
    const a = qrSvg('https://order.vhm.ng/zema/t/aaaa');
    const b = qrSvg('https://order.vhm.ng/zema/t/bbbb');
    expect(a).not.toBe(b);
  });

  it('honours the requested size', () => {
    expect(qrSvg(URL_UNDER_TEST, { size: 320 })).toContain('width="320"');
  });

  it('contains only SVG primitives, never a script or an element carrying the raw text', () => {
    const svg = qrSvg(URL_UNDER_TEST);
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<foreignObject');
    // The URL itself must not be embedded in the markup — it is encoded into the pattern.
    expect(svg).not.toContain('order.vhm.ng');
  });
});
