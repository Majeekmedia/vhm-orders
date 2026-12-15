'use client';

/**
 * The "Chef's picks" featured row.
 *
 * ## Why horizontal scroll and not a carousel
 *
 * A carousel hides items behind pagination. A scroll row shows everything at once and is
 * the pattern people already use on their phones. It also has no autoplay to get wrong.
 *
 * The rule from the UX guidelines is "avoid horizontal scrolling" of the PAGE. A
 * deliberate, contained scroll-snap rail is a different thing: it is one row, the page
 * never scrolls sideways, and each card snaps. `overscroll-behavior-x: contain` stops the
 * swipe from chaining out to the browser's back gesture.
 *
 * ## Tap targets
 *
 * Every card is a button with a 44px minimum height (NFR-006, and it is the difference
 * between a thumb hitting the dish and the one next to it).
 */

import type { FeaturedItemView } from './featured-row.types';

export function FeaturedRow({
  items,
  onSelect,
}: {
  items: readonly FeaturedItemView[];
  onSelect: (item: FeaturedItemView) => void;
}) {
  if (items.length === 0) return null;

  return (
    <section aria-label="Chef's picks" style={{ padding: '1.25rem 0 0.5rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          padding: '0 var(--sf-gutter)',
          marginBottom: '0.75rem',
        }}
      >
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--font-display), Georgia, serif',
            fontSize: '1.375rem',
            fontWeight: 700,
            color: 'var(--sf-text)',
          }}
        >
          Chef&apos;s picks
        </h2>
        <span style={{ fontSize: '0.75rem', color: 'var(--sf-text-muted)', fontWeight: 600 }}>
          {items.length} {items.length === 1 ? 'dish' : 'dishes'}
        </span>
      </div>

      <ul
        /*
         * `scrollPaddingInline` is what keeps the first card aligned with everything else.
         *
         * Without it the browser snaps the first card to the scrollport's edge and
         * discards the list's own left padding, so the card sits ~16px further left than
         * the heading above it and the menu below it - which is exactly what the client
         * saw. With it, the snap target is the padded edge, so the gutter survives a
         * scroll.
         */
        style={{
          margin: 0,
          padding: '0 var(--sf-gutter) 0.5rem',
          listStyle: 'none',
          display: 'flex',
          gap: '0.75rem',
          overflowX: 'auto',
          overscrollBehaviorX: 'contain',
          scrollSnapType: 'x proximity',
          scrollPaddingInline: 'var(--sf-gutter)',
          WebkitOverflowScrolling: 'touch',
          scrollbarWidth: 'none',
        }}
      >
        {items.map((item) => (
          <li
            key={item.id}
            style={{ flex: '0 0 auto', scrollSnapAlign: 'start', width: '10.5rem' }}
          >
            <button
              type="button"
              onClick={() => onSelect(item)}
              disabled={item.priceKobo === null}
              className="sf-focus"
              style={{
                display: 'block',
                width: '100%',
                padding: 0,
                border: '1px solid var(--sf-border)',
                borderRadius: '1rem',
                background: 'var(--sf-surface)',
                textAlign: 'left',
                cursor: item.priceKobo === null ? 'not-allowed' : 'pointer',
                overflow: 'hidden',
                opacity: item.priceKobo === null ? 0.55 : 1,
                transition: 'transform 200ms ease, box-shadow 200ms ease',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '4 / 3',
                  background: 'var(--sf-tint)',
                  overflow: 'hidden',
                }}
              >
                {item.imageUrl !== null ? (
                  <img
                    src={item.imageUrl}
                    alt=""
                    width={420}
                    height={315}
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
                  <div
                    aria-hidden="true"
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: '1.5rem',
                      color: 'var(--sf-primary)',
                    }}
                  >
                    {(item.name[0] ?? '').toUpperCase()}
                  </div>
                )}

                {item.tags.length > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '0.5rem',
                      left: '0.5rem',
                      padding: '0.1875rem 0.5rem',
                      borderRadius: '999px',
                      background: 'var(--sf-primary)',
                      color: 'var(--sf-on-primary)',
                      fontSize: '0.625rem',
                      fontWeight: 700,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                    }}
                  >
                    {item.tags[0]}
                  </span>
                )}
              </div>

              <div style={{ padding: '0.625rem 0.6875rem 0.75rem', display: 'grid', gap: '0.1875rem' }}>
                <span
                  style={{
                    fontSize: '0.875rem',
                    fontWeight: 600,
                    color: 'var(--sf-text)',
                    lineHeight: 1.25,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {item.name}
                </span>
                <span
                  style={{
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    color: 'var(--sf-accent)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {item.priceFormatted ?? 'Unavailable'}
                </span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
