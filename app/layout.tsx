/**
 * Root layout - design tokens, font and base document.
 *
 * ## Fonts
 *
 * One family for the console and admin: Plus Jakarta Sans, chosen in
 * design.md -> Visual design. It is loaded with next/font, which downloads the files at
 * BUILD time and serves them from our own origin. That matters for NFR-001 (p95 TTFB
 * under 1.5 s on Fast 3G): a runtime request to Google Fonts is a second connection the
 * customer's phone has to make before text can paint.
 *
 * The customer menu uses Playfair Display SC and Karla instead. That surface is loaded
 * inside the customer route, not here, so a console page never pays for fonts it does
 * not use. See design.md for the two-surface decision.
 *
 * ## CSS
 *
 * `globals.css` holds the design tokens - the single source of every colour, spacing and
 * type size the console uses. It is imported here so it is present on every route,
 * including the login page.
 */

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const consoleFont = Plus_Jakarta_Sans({
  subsets: ['latin'],
  // 400 body, 600 semibold buttons and sub-headings, 700 headings. No 800: nothing on
  // the console is a display size, and each extra weight is another file to download.
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-console',
});

export const metadata: Metadata = {
  title: 'Village Headmaster Orders',
  description: 'QR ordering for restaurants, bars and hotels.',
  // The platform attribution is enforced in the rendered output, not only here.
  applicationName: 'Village Headmaster',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={consoleFont.variable}>
      <body>{children}</body>
    </html>
  );
}
