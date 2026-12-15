/**
 * QR code rendering (FR-015).
 *
 * Wraps the encoder so the rest of the app has one small, tested function:
 * `qrSvg(url) -> an inline SVG string`. Everything about the QR spec (error correction,
 * module count, masking) stays inside the dependency; the only decision here is the
 * error-correction level and the quiet zone.
 *
 * ## Why error correction level 'M'
 *
 * A sticker on a table gets scuffed and photographed at an angle. 'M' (about 15% of the
 * code recoverable) is the usual print trade-off: more margin to survive damage than
 * 'L', without the larger module count that 'H' needs and the small sticker may not
 * afford.
 *
 * ## Why the output is inline SVG
 *
 * It needs no network, no image request and no second render pass. The content is only
 * `<rect>` elements produced by the encoder from our own URL — there is no user text and
 * no scripting in the output.
 *
 * ## Quiet zone
 *
 * QR codes need a light border around them or scanners fail. The encoder's SVG does not
 * include one, so this adds it via a white background rect and a margin in the viewBox.
 */

import qr from 'qrcode-generator';

/** The border a QR needs, in modules, so a scanner can find the edges. */
const QUIET_ZONE = 4;

export interface QrSvgOptions {
  /** Error-correction level. Defaults to 'M' — see the note above. */
  readonly ec?: 'L' | 'M' | 'Q' | 'H';
  /** Optional accent colour for the dark modules. Defaults to near-black. */
  readonly dark?: string;
  /** The pixel size of the output SVG. */
  readonly size?: number;
}

/**
 * Encode a string as a QR code and return a standalone `<svg>` string.
 *
 * The returned markup is safe to put into an element with `dangerouslySetInnerHTML`:
 * every element it contains is `<rect>` or `<path>` produced by the encoder from the
 * input it was given. Callers should not pass untrusted markup, but passing an untrusted
 * *URL* only changes the pattern of squares, never the element types.
 */
export function qrSvg(text: string, options: QrSvgOptions = {}): string {
  const ec = options.ec ?? 'M';
  const dark = options.dark ?? '#111827';
  const size = options.size ?? 220;

  const code = qr(0, ec);
  code.addData(text);
  code.make();

  const count = code.getModuleCount();
  const total = count + QUIET_ZONE * 2;
  const cell = size / total;

  let rects = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!code.isDark(row, col)) continue;
      const x = (col + QUIET_ZONE) * cell;
      const y = (row + QUIET_ZONE) * cell;
      // A hair of overlap (0.5) avoids faint seams between adjacent modules when
      // printed or scaled.
      rects += `<rect x="${round(x)}" y="${round(y)}" width="${round(cell + 0.5)}" height="${round(cell + 0.5)}" fill="${dark}"/>`;
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code">` +
    `<rect width="${size}" height="${size}" fill="#ffffff"/>` +
    rects +
    `</svg>`
  );
}

/** Two decimals is plenty at print resolution and keeps the markup small. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
