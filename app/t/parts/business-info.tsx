/**
 * The business info block on the customer site (FR-007).
 *
 * Renders the four content fields the owner set on the branding screen: about text,
 * opening hours, contact phone and social links. Shown on the landing page and each
 * venue page, where a guest deciding where to eat actually wants them.
 *
 * ## Why it renders nothing when empty
 *
 * All four fields are optional. A business that has set none gets no empty headings
 * and no blank card - the page simply does not have the section. An owner who has
 * not filled anything in should not see a box that says "no information".
 *
 * ## Why every value is already validated
 *
 * The loaders read the theme through `readPublishedTheme`, which drops an unsafe
 * social URL and an invalid phone before they arrive here. This block therefore
 * never has to decide whether a value is safe; it only lays out what it is given.
 * That keeps the trust boundary at one point (the loader) rather than in the view.
 */

import type { PublishedTheme } from '@/lib/published-branding';
import { hasBusinessInfo } from '@/lib/published-branding';

/** Strip a phone number to digits for a `tel:` link; keep the `+` for international. */
function telHref(phone: string): string {
  const trimmed = phone.trim();
  const plus = trimmed.startsWith('+') ? '+' : '';
  return `tel:${plus}${trimmed.replace(/[^0-9]/g, '')}`;
}

export function BusinessInfo({ theme }: { theme: PublishedTheme }) {
  if (!hasBusinessInfo(theme)) return null;

  return (
    <section
      aria-label="About this business"
      style={{
        margin: '0 var(--sf-gutter)',
        padding: '1.125rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        borderRadius: '1rem',
        display: 'grid',
        gap: '0.875rem',
      }}
    >
      {theme.aboutText !== '' && (
        <p
          style={{
            margin: 0,
            fontSize: '0.9375rem',
            lineHeight: 1.6,
            color: 'var(--sf-text)',
            whiteSpace: 'pre-line',
          }}
        >
          {theme.aboutText}
        </p>
      )}

      {theme.openingHours !== '' && (
        <div style={{ display: 'grid', gap: '0.1875rem' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '0.6875rem',
              fontWeight: 700,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: 'var(--sf-text-muted)',
            }}
          >
            Opening hours
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: '0.875rem',
              lineHeight: 1.55,
              color: 'var(--sf-text)',
              whiteSpace: 'pre-line',
            }}
          >
            {theme.openingHours}
          </p>
        </div>
      )}

      {theme.contactPhone !== null && (
        <div style={{ display: 'grid', gap: '0.1875rem' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '0.6875rem',
              fontWeight: 700,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: 'var(--sf-text-muted)',
            }}
          >
            Phone
          </h2>
          <a
            href={telHref(theme.contactPhone)}
            className="sf-focus"
            style={{
              fontSize: '0.9375rem',
              fontWeight: 600,
              color: 'var(--sf-accent)',
              textDecoration: 'none',
              width: 'fit-content',
            }}
          >
            {theme.contactPhone}
          </a>
        </div>
      )}

      {theme.socialLinks.length > 0 && (
        <div style={{ display: 'grid', gap: '0.375rem' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '0.6875rem',
              fontWeight: 700,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: 'var(--sf-text-muted)',
            }}
          >
            Follow us
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {theme.socialLinks.map((link) => {
              /*
               * The link *label* is the host, not the raw URL: a long profile URL
               * wrapping across three lines is unreadable, and the host is what a
               * guest recognises as "Instagram" or "X".
               */
              let label = link;
              try {
                label = new URL(link).host.replace(/^www\./, '');
              } catch {
                // A URL that fails to parse would already have been dropped in the
                // loader; keep the raw text as a last resort rather than crashing.
              }
              return (
                <a
                  key={link}
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="sf-focus"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: '2rem',
                    padding: '0 0.875rem',
                    borderRadius: '999px',
                    background: 'var(--sf-chip)',
                    color: 'var(--sf-text)',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  {label}
                </a>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
