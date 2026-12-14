'use client';

/**
 * The business landing page (FR-009a).
 *
 * ## What this page is for
 *
 * A guest arriving from Instagram, a Google search or a friend's link has no QR code. They
 * are not "at a table" as far as the system knows. So this page does two jobs in order:
 *
 *   1. **Convince them.** Photographs, the brand, the tagline, the dishes that are worth
 *      coming for. This is the shop window.
 *   2. **Get them to a table.** A picker that asks which table they are at and confirms it
 *      before opening a session.
 *
 * ## Why browsing is allowed without a table
 *
 * The menu and prices are visible immediately. Ordering is the only thing that needs a
 * table. Hiding the menu until a table is chosen would make the page useless as a shop
 * window, which is the whole reason it exists.
 *
 * ## Why the dish cards here do not add to a basket
 *
 * There is no session yet, so there is nothing to add to. A card that opened a cart would
 * have to either invent a table or drop the item silently. Tapping a dish here scrolls to
 * the picker, which is honest about the one thing the guest still has to do.
 */

import { useMemo } from 'react';
import { formatNaira } from '@/lib/money';
import { buildStorefrontTheme, themeToCssVars } from '@/lib/storefront-theme';
import { Hero } from '../[token]/hero';
import { FeaturedRow } from '../[token]/featured-row';
import type { FeaturedItemView } from '../[token]/featured-row.types';
import type { LandingPage } from '@/lib/landing-page';
import { TablePicker } from './table-picker';

export function LandingView({ page }: { page: LandingPage }) {
  const theme = useMemo(
    () =>
      buildStorefrontTheme({
        primaryColor: page.primaryColor,
        secondaryColor: page.secondaryColor,
        coverImageUrl: page.heroImages[0] ?? null,
        coverImageUrls: page.heroImages.slice(1),
      }),
    [page.primaryColor, page.secondaryColor, page.heroImages],
  );

  const allItems = useMemo(
    () => page.categories.flatMap((category) => category.items),
    [page.categories],
  );

  const featured: FeaturedItemView[] = useMemo(
    () =>
      page.showFeatured
        ? allItems
            .filter((item) => item.isFeatured)
            .slice(0, 8)
            .map((item) => ({
              id: item.id,
              name: item.name,
              imageUrl: item.imageUrl,
              priceKobo: item.priceKobo,
              priceFormatted: item.priceKobo === null ? null : formatNaira(item.priceKobo),
              tags: item.tags,
            }))
        : [],
    [allItems, page.showFeatured],
  );

  /** Tapping a dish sends the guest to the one thing still missing: their table. */
  const goToPicker = () => {
    const node = document.getElementById('choose-table');
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <main
      style={{
        ...themeToCssVars(theme),
        minHeight: '100vh',
        background: 'var(--sf-canvas)',
        color: 'var(--sf-text)',
        fontFamily: 'var(--font-body), system-ui, sans-serif',
      }}
    >
      <Hero
        businessName={page.businessName}
        tagline={page.tagline}
        servicePointLabel={null}
        slides={theme.heroImages.map((url) => ({ url, alt: '' }))}
      />

      {!page.available && (
        <div
          role="status"
          style={{
            margin: '1.25rem 1.25rem 0',
            padding: '1rem',
            borderRadius: '0.75rem',
            background: 'var(--sf-tint)',
            border: '1px solid var(--sf-border)',
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>{page.unavailableReason}</p>
        </div>
      )}

      {page.available && (
        <div id="choose-table" style={{ paddingTop: '1.25rem' }}>
          <TablePicker slug={page.businessSlug} tables={page.tables} />
        </div>
      )}

      {page.available && featured.length > 0 && (
        <FeaturedRow items={featured} onSelect={goToPicker} />
      )}

      {page.categories.length > 0 && (
        <div style={{ padding: '1.25rem 1.25rem 4rem' }}>
          <h2
            style={{
              margin: '0 0 1rem',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
            }}
          >
            The menu
          </h2>

          {page.categories.map((category) => (
            <section key={category.id} style={{ marginBottom: '1.75rem' }}>
              <h3
                style={{
                  margin: '0 0 0.75rem',
                  fontFamily: 'var(--font-display), Georgia, serif',
                  fontSize: '1.1875rem',
                  fontWeight: 700,
                }}
              >
                {category.name}
              </h3>

              <ul
                style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.625rem' }}
              >
                {category.items.map((item) => {
                  const unavailable = item.priceKobo === null;

                  return (
                    <li
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '0.875rem',
                        padding: '0.75rem',
                        background: 'var(--sf-surface)',
                        border: '1px solid var(--sf-border)',
                        borderRadius: '1rem',
                        opacity: unavailable ? 0.6 : 1,
                      }}
                    >
                      <div
                        aria-hidden="true"
                        style={{
                          flex: '0 0 auto',
                          width: '4.5rem',
                          height: '4.5rem',
                          borderRadius: '0.75rem',
                          overflow: 'hidden',
                          background: 'var(--sf-tint)',
                        }}
                      >
                        {item.imageUrl !== null ? (
                          <img
                            src={item.imageUrl}
                            alt=""
                            width={144}
                            height={144}
                            loading="lazy"
                            decoding="async"
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              display: 'block',
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              display: 'grid',
                              placeItems: 'center',
                              width: '100%',
                              height: '100%',
                              fontFamily: 'var(--font-display), Georgia, serif',
                              fontSize: '1.5rem',
                              fontWeight: 700,
                              color: 'var(--sf-primary)',
                            }}
                          >
                            {(item.name[0] ?? '').toUpperCase()}
                          </span>
                        )}
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
                          {item.name}
                        </p>
                        {item.description !== '' && (
                          <p
                            style={{
                              margin: '0.1875rem 0 0',
                              fontSize: '0.8125rem',
                              color: 'var(--sf-text-muted)',
                              lineHeight: 1.4,
                            }}
                          >
                            {item.description}
                          </p>
                        )}
                        <p
                          style={{
                            margin: '0.4375rem 0 0',
                            fontSize: '0.9375rem',
                            fontWeight: 700,
                            color: 'var(--sf-accent)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {unavailable ? 'Sold out' : formatNaira(item.priceKobo!)}
                        </p>
                      </div>

                      {page.available && page.tables.length > 0 && (
                        <button
                          type="button"
                          onClick={goToPicker}
                          disabled={unavailable}
                          className="sf-focus"
                          style={{
                            flex: '0 0 auto',
                            alignSelf: 'center',
                            padding: '0.5rem 0.875rem',
                            borderRadius: '0.625rem',
                            border: '1px solid var(--sf-primary)',
                            background: unavailable ? 'transparent' : 'var(--sf-primary)',
                            color: unavailable ? 'var(--sf-text-muted)' : 'var(--sf-on-primary)',
                            fontSize: '0.8125rem',
                            fontWeight: 700,
                            fontFamily: 'inherit',
                            cursor: unavailable ? 'not-allowed' : 'pointer',
                          }}
                        >
                          Order
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <footer
        style={{
          padding: '1.5rem 1.25rem 2.5rem',
          borderTop: '1px solid var(--sf-border)',
          fontSize: '0.75rem',
          color: 'var(--sf-text-muted)',
          textAlign: 'center',
        }}
      >
        {/*
          FR-009: the platform attribution is mandatory and no business setting removes it.
          Rendered server-side so it is in the served HTML, not injected by JavaScript.
        */}
        Powered by <strong>Village Headmaster</strong>
      </footer>
    </main>
  );
}
