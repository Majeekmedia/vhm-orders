/**
 * Customer menu layout - fonts and base styles for the storefront surface.
 *
 * ## Why this is a separate layout from the console
 *
 * The console is our product: Plus Jakarta Sans, our navy, dense rows. The customer menu
 * belongs to the BUSINESS (FR-007): its colours, its photos, and a display serif that
 * reads as hospitality. Loading Playfair Display SC for a restaurant guest and Plus
 * Jakarta Sans for a waiter are different jobs, so each surface loads only its own.
 *
 * ## Why the fonts are here and not in the root layout
 *
 * A console page must not download a serif it will never use - NFR-001 is a 1.5 s TTFB on
 * Fast 3G, and every extra font file is another round trip before text paints.
 *
 * ## Why the colour values are not here
 *
 * The palette is per-tenant. It is computed in lib/storefront-theme.ts from the business's
 * published branding and applied as CSS custom properties on the page itself. This file
 * only supplies the fonts and the surface-agnostic base.
 */

import type { ReactNode } from 'react';
import { Karla, Playfair_Display_SC } from 'next/font/google';

const display = Playfair_Display_SC({
  subsets: ['latin'],
  weight: ['400', '700'],
  display: 'swap',
  variable: '--font-display',
});

const body = Karla({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-body',
});

/**
 * The horizontal gutter for the whole customer surface.
 *
 * One value, one variable: every section - hero, chips, list, grid, featured rail, sheets
 * - aligns to it, so nothing can drift to a different edge and look misaligned. 16px is
 * the phone-standard margin; the client asked for the featured cards to move in from the
 * edge and the rest to come slightly closer, and this is the value both meet at.
 */
const GUTTER = '1rem';

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${display.variable} ${body.variable}`}
      style={{
        minHeight: '100vh',
        ['--sf-gutter' as string]: GUTTER,
      }}
    >
      {/* Scoped, because a console page must never inherit a serif or a rounded button. */}
      <style>{`
        .sf-focus:focus-visible {
          outline: 3px solid var(--sf-accent);
          outline-offset: 2px;
        }
        .sf-scroll::-webkit-scrollbar {
          display: none;
        }
        /*
          A deliberate horizontal rail (filter chips, featured row) hides its scrollbar:
          the row is one glanceable line, and a visible bar under it costs height on a
          phone for no information. The scroll itself still works, including by keyboard.
        */
        .sf-rail::-webkit-scrollbar {
          display: none;
        }
        /*
          The dish grid is 2-up on a phone. Above that it adds COLUMNS rather than
          stretching cards: a grid card is a thumbnail plus a name, and a thumbnail that
          grows to a third of a desktop screen is no longer a thumbnail. auto-fill with a
          fixed minimum is what caps the card size regardless of viewport.
        */
        @media (min-width: 40rem) {
          .sf-grid {
            grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)) !important;
          }
        }
        @media (min-width: 64rem) {
          .sf-grid {
            max-width: 72rem;
            margin-inline: auto !important;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .sf-fade, .sf-fade * {
            transition-duration: 0.01ms !important;
            animation-duration: 0.01ms !important;
          }
        }
        @keyframes sf-rise {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .sf-rise {
          animation: sf-rise 340ms ease both;
        }
      `}</style>
      {children}
    </div>
  );
}
