'use client';

/**
 * One venue's own page (FR-009a).
 *
 * ## What this page is
 *
 * The venue's shop window with the ordering door on it: a hero using the venue's own
 * photograph, its name and kind, its description, its table picker, and its full menu.
 *
 * ## Why the table picker lives here and not on `/zema`
 *
 * On the business landing page a guest has not chosen a product yet. Here they have:
 * they are looking at the restaurant, or the court, or the bar. So this is the right
 * place to ask "which table?" - and the answer is scoped to this venue's tables.
 *
 * ## Why a table link, not a form
 *
 * Confirming links to `/<business>/t/<token>`, the exact URL printed on the sticker, so
 * there is one ordering experience rather than a second parallel one.
 */

import { useMemo } from 'react';
import { formatNaira } from '@/lib/money';
import { buildStorefrontTheme, themeToCssVars } from '@/lib/storefront-theme';
import { flattenCategoryItems } from '@/lib/menu-tree';
import type { CustomerMenuItem } from '@/lib/customer-menu';
import { Hero } from '../[token]/hero';
import { BusinessInfo } from '../parts/business-info';
import type { VenuePage } from '@/lib/landing-page';

const VENUE_KIND_LABEL: Record<string, string> = {
  restaurant: 'Restaurant',
  bar: 'Bar',
  hotel: 'Hotel',
  court: 'Court',
};

export function VenueView({ page }: { page: VenuePage }) {
  const theme = useMemo(
    () =>
      buildStorefrontTheme({
        primaryColor: page.primaryColor,
        secondaryColor: page.secondaryColor,
        /*
         * The venue's own photo is the hero when it has one - this page is about this
         * venue, so its photograph should be the largest image. The business hero is the
         * fallback, so a venue without a photo still looks deliberate.
         */
        coverImageUrl: page.venue.coverImageUrl ?? page.heroImages[0] ?? null,
        coverImageUrls:
          page.venue.coverImageUrl !== null ? page.heroImages.slice(0, 2) : page.heroImages.slice(1),
      }),
    [page.primaryColor, page.secondaryColor, page.heroImages, page.venue.coverImageUrl],
  );

  const kindLabel = VENUE_KIND_LABEL[page.venue.kind] ?? 'Venue';

  /*
   * The eyebrow and the headline must never say the same thing. A venue named "Bar"
   * with kind "bar" would otherwise render "BAR" as the micro-label and "Bar" as the
   * title - a duplicated line that reads like a rendering bug. When they collide the
   * eyebrow is dropped: the wordmark already carries the business name, so saying it
   * twice would just move the duplication.
   */
  const eyebrow = page.venue.name.toLowerCase() === kindLabel.toLowerCase() ? '' : kindLabel;

  const itemCount = flattenCategoryItems(page.categories).length;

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
        variant="editorial"
        wordmark={page.businessName}
        logoUrl={page.logoUrl}
        /* An empty string is how `Hero` already means "no eyebrow", and it avoids
           `eyebrow={undefined}` which `exactOptionalPropertyTypes` rejects. */
        eyebrow={eyebrow}
        headline={page.venue.name}
        /* Spread so an absent description is absent, not `undefined` - the flag is on. */
        {...(page.venue.description !== '' ? { body: page.venue.description } : {})}
        slides={theme.heroImages.map((url) => ({ url, alt: '' }))}
      />

      <div
        style={{
          position: 'relative',
          marginTop: '-1.5rem',
          borderRadius: '1.75rem 1.75rem 0 0',
          background: 'var(--sf-canvas)',
          paddingTop: '1.5rem',
        }}
      >
        <div style={{ padding: '0 var(--sf-gutter)' }}>
          <a
            href={`/${page.businessSlug}`}
            className="sf-focus"
            style={{
              display: 'inline-block',
              fontSize: '0.8125rem',
              color: 'var(--sf-accent)',
              textDecoration: 'none',
              fontWeight: 700,
            }}
          >
            All of {page.businessName}
          </a>
        </div>
      </div>

      {page.orderable ? (
        <div style={{ paddingTop: '1rem' }}>
          {/*
            Client decision 2026-12-24: one QR per venue. This page is the shop window;
            the ordering door is the venue's QR route, which opens the same menu and asks
            "which table?" when the owner has turned that on. The old per-table picker
            that sent guests to each table's own QR URL is gone with the per-table QR.
          */}
          {page.qrToken !== '' ? (
            <section
              aria-label="Order from this venue"
              style={{
                margin: '0 var(--sf-gutter)',
                padding: '1.25rem',
                borderRadius: '1rem',
                background: 'var(--sf-surface)',
                border: '1px solid var(--sf-border)',
                boxShadow: '0 1px 3px rgba(26,20,16,0.06)',
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-display), Georgia, serif',
                  fontSize: '1.25rem',
                  fontWeight: 700,
                  color: 'var(--sf-text)',
                }}
              >
                Order from {page.venue.name}
              </h2>
              <p
                style={{
                  margin: '0.375rem 0 0.875rem',
                  fontSize: '0.875rem',
                  color: 'var(--sf-text-muted)',
                }}
              >
                {page.askTableOnScan && page.tables.length > 0
                  ? 'You will be asked which table you are at so staff know where to bring your order.'
                  : 'Order right from this page.'}
              </p>
              <a
                href={`/${page.businessSlug}/t/${page.qrToken}`}
                className="sf-focus"
                style={{
                  display: 'block',
                  padding: '0.875rem 1rem',
                  borderRadius: '0.75rem',
                  background: 'var(--sf-primary)',
                  color: 'var(--sf-on-primary)',
                  fontSize: '1rem',
                  fontWeight: 700,
                  textAlign: 'center',
                  textDecoration: 'none',
                }}
              >
                Start an order
              </a>
            </section>
          ) : null}
        </div>
      ) : (
        <div
          role="status"
          style={{
            margin: '1rem var(--sf-gutter) 0',
            padding: '1rem',
            borderRadius: '0.75rem',
            background: 'var(--sf-tint)',
            border: '1px solid var(--sf-border)',
            fontSize: '0.875rem',
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>Ordering is not open right now</p>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--sf-text-muted)' }}>
            {page.closedReason ?? 'This venue is not taking orders at the moment.'}
          </p>
        </div>
      )}

      {page.categories.length > 0 && (
        <div style={{ padding: '1.5rem var(--sf-gutter) 4rem' }}>
          <h2
            style={{
              margin: '0 0 1rem',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
            }}
          >
            The menu
            <span
              style={{
                marginLeft: '0.5rem',
                fontFamily: 'var(--font-body), system-ui, sans-serif',
                fontSize: '0.8125rem',
                fontWeight: 400,
                color: 'var(--sf-text-muted)',
              }}
            >
              {itemCount} {itemCount === 1 ? 'dish' : 'dishes'}
            </span>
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

              {/*
                A parent category may hold its own dishes AND sub-categories (Drinks >
                Alcoholic). Its own dishes are listed first, then each child under its own
                heading, so nothing is hidden behind a heading with no dishes under it.
              */}
              {category.items.length > 0 && (
                <VenueDishList items={category.items} layout={page.menuLayout} />
              )}

              {(category.children ?? []).map((child) => (
                <div key={child.id} style={{ marginTop: '1.25rem' }}>
                  <h4
                    style={{
                      margin: '0 0 0.5rem',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      letterSpacing: '0.14em',
                      textTransform: 'uppercase',
                      color: 'var(--sf-text-muted)',
                    }}
                  >
                    {child.name}
                  </h4>
                  <VenueDishList items={child.items} layout={page.menuLayout} />
                </div>
              ))}
            </section>
          ))}
        </div>
      )}

      {/** FR-007: business info, when the owner has set any of the four fields. */}
      <div style={{ padding: '1rem 0 0.5rem' }}>
        <BusinessInfo
          theme={{
            tagline: page.tagline,
            primaryColor: page.primaryColor,
            secondaryColor: page.secondaryColor,
            aboutText: page.aboutText,
            openingHours: page.openingHours,
            contactPhone: page.contactPhone,
            socialLinks: page.socialLinks,
          }}
        />
      </div>

      <footer
        style={{
          padding: '1.5rem var(--sf-gutter) 2.5rem',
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

/**
 * Renders one list of dishes in the FR-008 layout the venue resolved to (the
 * business's choice, or this venue's override).
 *
 * List is the row layout this page always had. Grid is two columns of photo tiles,
 * and gallery is a single column of large 4:3 photo cards. The three are visibly
 * different on purpose: FR-008 asks for three layouts, not one layout with a name.
 */
function VenueDishList({
  items,
  layout,
}: {
  items: readonly CustomerMenuItem[];
  layout: 'grid' | 'list' | 'gallery';
}) {
  if (layout === 'gallery') {
    return (
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.875rem' }}>
        {items.map((item) => (
          <VenueGalleryDish key={item.id} item={item} />
        ))}
      </ul>
    );
  }

  if (layout === 'grid') {
    return (
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '0.625rem',
        }}
      >
        {items.map((item) => (
          <VenueGridDish key={item.id} item={item} />
        ))}
      </ul>
    );
  }

  return (
    <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.625rem' }}>
      {items.map((item) => (
        <VenueDish key={item.id} item={item} />
      ))}
    </ul>
  );
}

/** The grid tile on the venue page: a short 16:9 photo, name and price. */
function VenueGridDish({ item }: { item: CustomerMenuItem }) {
  const unavailable = item.priceKobo === null;

  return (
    <li
      style={{
        display: 'grid',
        gap: '0.25rem',
        padding: '0.375rem 0.375rem 0.5rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        borderRadius: '0.875rem',
        opacity: unavailable ? 0.6 : 1,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '100%',
          aspectRatio: '16 / 9',
          borderRadius: '0.625rem',
          overflow: 'hidden',
          background: 'var(--sf-chip)',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {item.imageUrl !== null ? (
          <img
            src={item.imageUrl}
            alt=""
            width={360}
            height={203}
            loading="lazy"
            decoding="async"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <span
            style={{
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
      <p style={{ margin: 0, fontSize: '0.8125rem', fontWeight: 700, lineHeight: 1.25 }}>
        {item.name}
      </p>
      <p
        style={{
          margin: 0,
          fontSize: '0.8125rem',
          fontWeight: 700,
          color: 'var(--sf-accent)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {unavailable ? 'Sold out' : formatNaira(item.priceKobo!)}
      </p>
    </li>
  );
}

/** The gallery card on the venue page: one large 4:3 photo, name, description, price. */
function VenueGalleryDish({ item }: { item: CustomerMenuItem }) {
  const unavailable = item.priceKobo === null;

  return (
    <li
      style={{
        display: 'grid',
        gap: '0.375rem',
        padding: '0.5rem 0.5rem 0.625rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        borderRadius: '1rem',
        opacity: unavailable ? 0.6 : 1,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '100%',
          aspectRatio: '4 / 3',
          borderRadius: '0.75rem',
          overflow: 'hidden',
          background: 'var(--sf-chip)',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {item.imageUrl !== null ? (
          <img
            src={item.imageUrl}
            alt=""
            width={480}
            height={360}
            loading="lazy"
            decoding="async"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <span
            style={{
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '2.25rem',
              fontWeight: 700,
              color: 'var(--sf-primary)',
            }}
          >
            {(item.name[0] ?? '').toUpperCase()}
          </span>
        )}
      </div>
      <p style={{ margin: 0, fontSize: '1rem', fontWeight: 700, padding: '0 0.125rem' }}>
        {item.name}
      </p>
      {item.description !== '' && (
        <p
          style={{
            margin: 0,
            fontSize: '0.8125rem',
            lineHeight: 1.45,
            color: 'var(--sf-text-muted)',
            padding: '0 0.125rem',
          }}
        >
          {item.description}
        </p>
      )}
      <p
        style={{
          margin: 0,
          fontSize: '1rem',
          fontWeight: 700,
          color: 'var(--sf-accent)',
          fontVariantNumeric: 'tabular-nums',
          padding: '0 0.125rem',
        }}
      >
        {unavailable ? 'Sold out' : formatNaira(item.priceKobo!)}
      </p>
    </li>
  );
}

/**
 * One dish on the venue page.
 *
 * Extracted so a parent category and each of its sub-categories render dishes with
 * exactly the same markup - the alternative was the item list duplicated per nesting
 * level, which is how two levels end up looking different.
 */
function VenueDish({ item }: { item: CustomerMenuItem }) {
  const unavailable = item.priceKobo === null;

  return (
    <li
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
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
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
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>{item.name}</p>
        {item.tags.length > 0 && (
          <p
            style={{
              margin: '0.25rem 0 0',
              fontSize: '0.625rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--sf-accent)',
            }}
          >
            {item.tags.join(' / ')}
          </p>
        )}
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
    </li>
  );
}
