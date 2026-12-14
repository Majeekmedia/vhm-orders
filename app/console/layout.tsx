/**
 * Console shell - the frame around every /console screen.
 *
 * ## Why a layout rather than a component per page
 *
 * Every console page previously wrapped itself in its own `<main>` with its own
 * `padding: '2rem'` and `maxWidth: '56rem'` or `'72rem'`. The result was screens that
 * did not line up with each other. A route layout means there is one frame, and a new
 * page gets it for free.
 *
 * ## What is NOT here
 *
 * The auth guard. Each page still calls `getConsoleContext()` and `notFound()` itself,
 * because the guard must run per-page (a layout cannot stop a page from rendering) and
 * because the permission differs per screen. The layout only paints the frame.
 *
 * ## Accessibility
 *
 * A skip link is the first focusable element: a keyboard user can jump straight to the
 * content instead of tabbing through the nav on every page (NFR-006).
 */

import type { ReactNode } from 'react';
import Link from 'next/link';

export const metadata = {
  robots: { index: false, follow: false },
};

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a
        href="#console-content"
        className="focus-ring"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: 'var(--space-2)',
          padding: 'var(--space-2) var(--space-3)',
          background: 'var(--color-primary)',
          color: 'var(--color-on-primary)',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-base)',
          textDecoration: 'none',
          zIndex: 100,
        }}
      >
        Skip to content
      </a>

      <header
        style={{
          background: 'var(--color-surface)',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        <div
          style={{
            maxWidth: 'var(--console-max-width)',
            margin: '0 auto',
            padding: 'var(--space-3) var(--space-6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-4)',
          }}
        >
          <Link
            href="/console"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
              textDecoration: 'none',
              color: 'var(--color-text)',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: 'grid',
                placeItems: 'center',
                width: '1.75rem',
                height: '1.75rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--color-primary)',
                color: 'var(--color-on-primary)',
                fontWeight: 'var(--weight-bold)',
                fontSize: 'var(--text-sm)',
              }}
            >
              V
            </span>
            <span style={{ fontWeight: 'var(--weight-semibold)', fontSize: 'var(--text-md)' }}>
              Village Headmaster
            </span>
          </Link>

          <form action="/logout" method="post">
            <button
              type="submit"
              className="focus-ring"
              style={{
                background: 'none',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                padding: 'var(--space-1) var(--space-3)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-sm)',
                color: 'var(--color-text-muted)',
                cursor: 'pointer',
              }}
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main
        id="console-content"
        style={{
          flex: 1,
          width: '100%',
          maxWidth: 'var(--console-max-width)',
          margin: '0 auto',
          padding: 'var(--space-8) var(--space-6)',
        }}
      >
        {children}
      </main>
    </div>
  );
}
