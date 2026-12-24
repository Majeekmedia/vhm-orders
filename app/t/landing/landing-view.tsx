'use client';

/**
 * The business landing page (FR-009a), laid out to the reference design.
 *
 * ## The shape, top to bottom
 *
 *   hero        full-bleed photo, wordmark, letter-spaced eyebrow, a large serif
 *               headline, one supporting line, and ONE accent pill CTA ("Explore Menu").
 *               The pill is the only accent-coloured control on the screen.
 *   sheet       a cream panel rising over the bottom of the photo with rounded top
 *               corners, so the content reads as sliding up over the photograph.
 *   venues       a row of round icon buttons - one per venue - each with its own label.
 *               This is the "quick action" row in the reference, mapped to real data.
 *   featured     one section per venue: a serif heading, a "see the menu" link, and a
 *               horizontal rail of that venue's starred dishes. This is the "other
 *               featured contents of each venue" the client asked for.
 *
 * ## Why the quick links are the venues
 *
 * The reference draws four generic quick actions (Order Food, Book a Table, Offers,
 * Nearby). We have real things to link to instead: the venues themselves. So the row is
 * generated from `page.venues` - a business with two venues gets two buttons, one with
 * six gets six. No invented buttons that lead nowhere.
 *
 * ## Why the menu is not a long list here
 *
 * A landing page shows a business's best; the full menu belongs to a venue page. Each
 * venue section therefore shows only its starred dishes, in a scroll rail, with a link
 * through to the venue's own page for everything.
 */

import { useMemo } from 'react';
import { formatNaira } from '@/lib/money';
import { buildStorefrontTheme, themeToCssVars } from '@/lib/storefront-theme';
import { Hero } from '../[token]/hero';
import { BusinessInfo } from '../parts/business-info';
import { InstallPrompt } from '@/components/install-prompt';
import type { LandingPage, VenueCard, LandingFeaturedItem } from '@/lib/landing-page';
import {
  IconBall,
  IconBed,
  IconChevronRight,
  IconCutlery,
  IconGlass,
  IconMenuBook,
} from '../parts/icons';

const VENUE_KIND_LABEL: Record<string, string> = {
  restaurant: 'Restaurant',
  bar: 'Bar',
  hotel: 'Hotel',
  court: 'Court',
};

/** A short verb for a venue's quick button, from its kind. */
const VENUE_VERB: Record<string, string> = {
  restaurant: 'Order food',
  bar: 'Drinks',
  hotel: 'Rooms',
  court: 'Book court',
};

/**
 * The accent colour is `--sf-accent`, derived from the business's secondary colour.
 * White text on it needs checking - `readableOn` in storefront-theme already gives the
 * theme an `onPrimary`, so the same contrast logic decides the pill's text colour here.
 */
function pillTextColour(accent: string): string {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(accent);
  if (!hex) return '#ffffff';
  const r = parseInt(hex[1]!, 16) / 255;
  const g = parseInt(hex[2]!, 16) / 255;
  const b = parseInt(hex[3]!, 16) / 255;
  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  // White on a dark accent, near-black on a light one - the same rule as the theme.
  return lum > 0.55 ? '#1e160c' : '#ffffff';
}

function venueIcon(kind: string, size = 22) {
  if (kind === 'bar') return <IconGlass size={size} />;
  if (kind === 'hotel') return <IconBed size={size} />;
  if (kind === 'court') return <IconBall size={size} />;
  return <IconCutlery size={size} />;
}

/**
 * The eyebrow line above the headline. The reference uses a short, letter-spaced,
 * sentence-fragment upper line. We do not invent marketing copy - if the business has no
 * tagline, the venue count is the honest micro-label.
 */
function eyebrowFor(page: LandingPage): string {
  if (page.venues.length > 1) return `${page.venues.length} ways to enjoy`;
  if (page.venues.length === 1) return VENUE_KIND_LABEL[page.venues[0]!.kind] ?? 'Welcome';
  return 'Welcome';
}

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

  const pillText = pillTextColour(theme.accent);

  /*
   * The hero headline is the tagline when there is one, else the business name. A
   * tagline is marketing copy the owner wrote for exactly this spot; the name alone
   * would duplicate the wordmark.
   */
  const headline = page.tagline !== '' ? page.tagline : page.businessName;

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
        eyebrow={eyebrowFor(page)}
        headline={headline}
        /* Spread rather than `action={undefined}`: `exactOptionalPropertyTypes` treats an
           explicit undefined as different from an absent prop. No venues means no CTA,
           because a button to a section that does not exist is a dead link. */
        {...(page.venues.length > 0
          ? { action: { label: 'Explore Menu', href: '#venues' } }
          : {})}
        slides={theme.heroImages.map((url) => ({ url, alt: '' }))}
      />

      {/*
        The cream sheet. Rounded top corners pull it up over the bottom of the photo.
        `marginTop: '-1.5rem'` is what makes the overlap: the sheet is layered on the
        image rather than sitting under it.
      */}
      <div
        style={{
          position: 'relative',
          marginTop: '-1.5rem',
          borderRadius: '1.75rem 1.75rem 0 0',
          background: 'var(--sf-canvas)',
          paddingTop: '1.5rem',
          paddingBottom: '1rem',
        }}
      >
        {!page.available && (
          <div
            role="status"
            style={{
              margin: '0 var(--sf-gutter) 1rem',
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
              margin: '0 var(--sf-gutter) 1rem',
              fontSize: '0.9375rem',
              color: 'var(--sf-text-muted)',
              textAlign: 'center',
            }}
          >
            This business has no venues open yet.
          </p>
        )}

        {page.venues.length > 0 && (
          <section id="venues" aria-label="Venues" style={{ paddingBottom: '0.5rem' }}>
            {/* The quick-action row: one round button per venue. */}
            <div
              style={{
                display: 'flex',
                gap: '0.875rem',
                padding: '0 var(--sf-gutter)',
                overflowX: 'auto',
                overscrollBehaviorX: 'contain',
                WebkitOverflowScrolling: 'touch',
                scrollbarWidth: 'none',
              }}
            >
              {page.venues.map((venue) => (
                <a
                  key={venue.id}
                  href={`/${page.businessSlug}/v/${venue.slug}`}
                  className="sf-focus"
                  style={{
                    display: 'grid',
                    justifyItems: 'center',
                    gap: '0.4375rem',
                    flex: '0 0 auto',
                    width: '4.5rem',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'grid',
                      placeItems: 'center',
                      width: '3.25rem',
                      height: '3.25rem',
                      borderRadius: '50%',
                      background: 'var(--sf-primary)',
                      color: theme.onPrimary,
                    }}
                  >
                    {venueIcon(venue.kind)}
                  </span>
                  <span
                    style={{
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      textAlign: 'center',
                      lineHeight: 1.2,
                      color: 'var(--sf-text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      width: '100%',
                    }}
                  >
                    {VENUE_VERB[venue.kind] ?? venue.name}
                  </span>
                </a>
              ))}
            </div>

            {/* One featured section per venue. */}
            {page.venues.map((venue) => (
              <VenueFeaturedSection
                key={venue.id}
                venue={venue}
                businessSlug={page.businessSlug}
                onPrimary={theme.onPrimary}
              />
            ))}
          </section>
        )}
      </div>

      {/* FR-007: about, hours, phone and social links, when the owner has set them. */}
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
      <InstallPrompt />
    </main>
  );
}

function VenueFeaturedSection({
  venue,
  businessSlug,
  onPrimary,
}: {
  venue: VenueCard;
  businessSlug: string;
  onPrimary: string;
}) {
  const kindLabel = VENUE_KIND_LABEL[venue.kind] ?? 'Venue';
  const href = `/${businessSlug}/v/${venue.slug}`;

  return (
    <section style={{ padding: '1.5rem 0 0.25rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0 var(--sf-gutter)',
          marginBottom: '0.625rem',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              fontSize: '0.625rem',
              fontWeight: 700,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: 'var(--sf-accent)',
            }}
          >
            {kindLabel}
          </p>
          <h2
            style={{
              margin: '0.125rem 0 0',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
              lineHeight: 1.15,
            }}
          >
            {venue.name}
          </h2>
        </div>

        <a
          href={href}
          className="sf-focus"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            flex: '0 0 auto',
            fontSize: '0.8125rem',
            fontWeight: 700,
            color: 'var(--sf-primary)',
            textDecoration: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          See menu
          <IconChevronRight size={15} />
        </a>
      </div>

      {venue.description !== '' && (
        <p
          style={{
            margin: '0 0 0.875rem',
            padding: '0 var(--sf-gutter)',
            fontSize: '0.875rem',
            lineHeight: 1.5,
            color: 'var(--sf-text-muted)',
          }}
        >
          {venue.description}
        </p>
      )}

      {venue.featured.length > 0 ? (
        /*
         * A horizontal scroll rail. The reference uses a 2-up card grid for a full menu;
         * on the landing page a rail keeps each venue to one glanceable row, which is
         * what makes several venues scannable instead of endless.
         */
        <ul
          className="sf-rail"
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
          {venue.featured.map((item) => (
            <li
              key={item.id}
              style={{ flex: '0 0 auto', scrollSnapAlign: 'start', width: '9.5rem' }}
            >
              <FeaturedCard item={item} venueHref={href} onPrimary={onPrimary} />
            </li>
          ))}
        </ul>
      ) : (
        <p
          style={{
            margin: '0 0 0.5rem',
            padding: '0 var(--sf-gutter)',
            fontSize: '0.8125rem',
            color: 'var(--sf-text-muted)',
          }}
        >
          {/*
            Client decision 2026-12-24: a venue takes orders by scanning its OWN QR code,
            so "orderable" is the venue being open - not how many tables it has. A court
            with no tables is orderable; the line below must not say it is not.
          */}
          {venue.orderable
            ? venue.openCount > 0
              ? `${venue.openCount} ${venue.openCount === 1 ? 'spot' : 'spots'} open - see the menu`
              : 'Open for ordering - see the menu'
            : 'Not open for ordering right now'}
        </p>
      )}
    </section>
  );
}

function FeaturedCard({
  item,
  venueHref,
  onPrimary,
}: {
  item: LandingFeaturedItem;
  venueHref: string;
  onPrimary: string;
}) {
  const unavailable = item.priceKobo === null;

  return (
    <a
      href={venueHref}
      className="sf-focus"
      aria-label={
        unavailable ? `${item.name} - unavailable` : `${item.name}, ${formatNaira(item.priceKobo!)}`
      }
      style={{
        display: 'block',
        borderRadius: '1rem',
        overflow: 'hidden',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        boxShadow: '0 1px 3px rgba(30,22,12,0.06)',
        textDecoration: 'none',
        color: 'inherit',
      }}
    >
      <div
        style={{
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
            width={380}
            height={285}
            loading="lazy"
            decoding="async"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <span
            aria-hidden="true"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: '100%',
              height: '100%',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.75rem',
              fontWeight: 700,
              color: 'var(--sf-primary)',
            }}
          >
            {(item.name[0] ?? '').toUpperCase()}
          </span>
        )}
      </div>

      <div style={{ padding: '0.5625rem 0.6875rem 0.6875rem', display: 'grid', gap: '0.1875rem' }}>
        <span
          style={{
            fontSize: '0.8125rem',
            fontWeight: 600,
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
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.375rem',
          }}
        >
          <span
            style={{
              fontSize: '0.8125rem',
              fontWeight: 700,
              color: 'var(--sf-accent)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {unavailable ? 'Sold out' : formatNaira(item.priceKobo!)}
          </span>
          {/*
            The reference draws a round (+) here. This card is a link to the venue page,
            not an add-to-basket control (there is no session yet on the landing page), so
            it carries the arrow chip instead - the affordance matches what it does.
          */}
          <span
            aria-hidden="true"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: '1.5rem',
              height: '1.5rem',
              borderRadius: '50%',
              background: 'var(--sf-primary)',
              color: onPrimary,
            }}
          >
            <IconChevronRight size={13} />
          </span>
        </span>
      </div>
    </a>
  );
}
