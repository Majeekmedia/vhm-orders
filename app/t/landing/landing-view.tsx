'use client';

/**
 * The business landing page (FR-009a): a shop window showing one card per venue.
 *
 * ## Why venue cards and not one long menu
 *
 * A business like Zema sells three different things under one name - a restaurant, a
 * hotel and a basketball court. A single table dropdown and one menu would make a guest
 * wonder which product they were looking at. A card per venue answers that immediately:
 * here is the restaurant, here is the court, pick one.
 *
 * ## What a card carries
 *
 * Its photograph, its name and type, a sentence about it, how many tables are open right
 * now, and the dishes the owner starred for that venue. Tapping the card goes to that
 * venue's own page, which has the full menu and its own table picker.
 *
 * ## What it deliberately does NOT do
 *
 * There is no table picker on this page any more. A guest standing in front of a
 * business's front door does not have a table number - they have not chosen a product yet.
 * The picker lives on the venue page, where one product has been chosen.
 */

import { useMemo } from 'react';
import { formatNaira } from '@/lib/money';
import { buildStorefrontTheme, themeToCssVars } from '@/lib/storefront-theme';
import { Hero } from '../[token]/hero';
import type { LandingPage, VenueCard } from '@/lib/landing-page';

const VENUE_KIND_LABEL: Record<string, string> = {
  restaurant: 'Restaurant',
  bar: 'Bar',
  hotel: 'Hotel',
  court: 'Court',
};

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

      {page.available && page.venues.length === 0 && (
        <p
          style={{
            margin: '2rem 1.25rem',
            fontSize: '0.9375rem',
            color: 'var(--sf-text-muted)',
            textAlign: 'center',
          }}
        >
          This business has no venues open yet.
        </p>
      )}

      {page.venues.length > 0 && (
        <section style={{ padding: '1.5rem 1.25rem 4rem' }}>
          <h2
            style={{
              margin: '0 0 1rem',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
            }}
          >
            What we offer
          </h2>

          <div
            style={{
              display: 'grid',
              gap: '1rem',
              gridTemplateColumns: 'repeat(auto-fill, minmax(17rem, 1fr))',
            }}
          >
            {page.venues.map((venue) => (
              <VenueCardView key={venue.id} venue={venue} businessSlug={page.businessSlug} />
            ))}
          </div>
        </section>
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

function VenueCardView({ venue, businessSlug }: { venue: VenueCard; businessSlug: string }) {
  const kindLabel = VENUE_KIND_LABEL[venue.kind] ?? 'Venue';

  return (
    <article
      style={{
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        borderRadius: '1.25rem',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Photo, or a monogram tile when the owner has not set one. */}
      <div
        aria-hidden="true"
        style={{
          width: '100%',
          aspectRatio: '16 / 9',
          background: 'var(--sf-tint)',
          overflow: 'hidden',
        }}
      >
        {venue.coverImageUrl !== null ? (
          <img
            src={venue.coverImageUrl}
            alt=""
            width={640}
            height={360}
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
              fontSize: '2.25rem',
              fontWeight: 700,
              color: 'var(--sf-primary)',
            }}
          >
            {(venue.name[0] ?? '').toUpperCase()}
          </span>
        )}
      </div>

      <div style={{ padding: '0.875rem 1rem 1rem', display: 'grid', gap: '0.375rem', flex: 1 }}>
        <p
          style={{
            margin: 0,
            fontSize: '0.625rem',
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'var(--sf-accent)',
          }}
        >
          {kindLabel}
        </p>
        <h3
          style={{
            margin: 0,
            fontFamily: 'var(--font-display), Georgia, serif',
            fontSize: '1.1875rem',
            fontWeight: 700,
            color: 'var(--sf-text)',
          }}
        >
          {venue.name}
        </h3>

        {venue.description !== '' && (
          <p
            style={{
              margin: '0.125rem 0 0',
              fontSize: '0.8125rem',
              lineHeight: 1.45,
              color: 'var(--sf-text-muted)',
            }}
          >
            {venue.description}
          </p>
        )}

        {venue.featured.length > 0 && (
          <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: 'var(--sf-text-muted)' }}>
            {venue.featured
              .map((item) =>
                item.priceKobo === null ? item.name : `${item.name} ${formatNaira(item.priceKobo)}`,
              )
              .join('  ·  ')}
          </p>
        )}

        <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: 'var(--sf-text-muted)' }}>
          {venue.openCount === 0
            ? 'Not open for ordering right now'
            : `${venue.openCount} ${venue.openCount === 1 ? 'spot' : 'spots'} open for ordering`}
        </p>

        <a
          href={`/${businessSlug}/v/${venue.slug}`}
          className="sf-focus"
          style={{
            display: 'block',
            marginTop: '0.625rem',
            padding: '0.75rem 1rem',
            borderRadius: '0.75rem',
            background: 'var(--sf-primary)',
            color: 'var(--sf-on-primary)',
            fontSize: '0.875rem',
            fontWeight: 700,
            textAlign: 'center',
            textDecoration: 'none',
          }}
        >
          See the {kindLabel.toLowerCase()} menu
        </a>
      </div>
    </article>
  );
}
