'use client';

/**
 * The storefront hero: a full-bleed photo behind an editorial title block.
 *
 * ## The shape, taken from the reference design
 *
 *   top row      wordmark (landing) or a back control (menu, venue, dish)
 *   eyebrow      small uppercase line, letter-spaced - the reference's signature trait
 *   headline     large serif, tight leading, the loudest thing on the page
 *   body         one supporting line, never a paragraph
 *   cta          a single pill button - the only accent-coloured control on a screen
 *
 * ## Two variants
 *
 *   `editorial`  the landing page and a venue page: the wordmark, a serif headline, an
 *                accent pill CTA, and slide dots.
 *   `title`      a menu page: a back control and the page title ("Our Menu"). Shorter,
 *                because the content below IS the page.
 *
 * Both share the photo, the scrim, the swipe gesture and the dots, so a guest learns one
 * interaction and it works everywhere.
 *
 * ## Why it does NOT autoplay
 *
 * WCAG 2.2.2 says content that moves automatically for more than five seconds must have a
 * pause control. A food hero is decorative, so the honest answer is not a pause button
 * nobody presses - it is no autoplay. The guest swipes, taps a dot, or uses the arrow
 * keys. Nothing moves unless they ask it to.
 *
 * ## The scrim
 *
 * Always present. White text over a bright food photo is unreadable, and whether the
 * photo is bright is not something we control. Heaviest at the bottom, where the title
 * sits, lightest at the top.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { IconChevronLeft, IconChevronRight } from '../parts/icons';

export interface HeroSlide {
  readonly url: string;
  /** Alt text. Decorative slides pass an empty string and are hidden from AT. */
  readonly alt: string;
}

export interface HeroAction {
  readonly label: string;
  /** An in-page anchor (`#venues`) or a route (`/zema/v/bar`). */
  readonly href: string;
}

export interface HeroProps {
  /** `editorial` for a landing or venue page, `title` for a menu page. */
  readonly variant?: 'editorial' | 'title';
  /** Small uppercase line above the headline. */
  readonly eyebrow?: string;
  /** The large serif line. The page title on a `title` hero. */
  readonly headline: string;
  /** One short supporting line. Keep it to one sentence - it sits on a photo. */
  readonly body?: string;
  /** The wordmark shown top-left on an `editorial` hero. */
  readonly wordmark?: string;
  /**
   * Business logo URL (client decision 2026-12-24). When set, the logo replaces the
   * text wordmark so a guest sees the business's own mark on its storefront and menu.
   */
  readonly logoUrl?: string | null;
  /** The back control on a `title` hero. */
  readonly backHref?: string;
  /** The single pill CTA. */
  readonly action?: HeroAction;
  readonly slides: readonly HeroSlide[];
  /** Optional extra content rendered over the hero. */
  readonly children?: React.ReactNode;
}

export function Hero({
  variant = 'editorial',
  eyebrow,
  headline,
  body,
  wordmark,
  logoUrl,
  backHref,
  action,
  slides,
  children,
}: HeroProps) {
  const [index, setIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const count = slides.length;

  const goTo = useCallback(
    (next: number) => {
      if (count === 0) return;
      // Wrap, so the arrows never dead-end at the first or last slide.
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  useEffect(() => {
    if (count < 2) return;

    function onKey(event: KeyboardEvent) {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((current) => (current + 1) % count);
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((current) => (current - 1 + count) % count);
      }
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count]);

  function onTouchStart(event: React.TouchEvent) {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }

  function onTouchEnd(event: React.TouchEvent) {
    const start = touchStartX.current;
    const end = event.changedTouches[0]?.clientX ?? null;
    touchStartX.current = null;
    if (start === null || end === null) return;

    const distance = end - start;
    // 40px: below this it is a tap or an accidental brush, not a swipe.
    if (Math.abs(distance) < 40) return;
    goTo(distance < 0 ? index + 1 : index - 1);
  }

  const tall = variant === 'editorial';

  return (
    <header
      style={{
        position: 'relative',
        minHeight: tall ? '20.5rem' : '13.5rem',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '1rem var(--sf-gutter) 2.5rem',
        overflow: 'hidden',
        background: 'var(--sf-primary)',
        color: '#ffffff',
        isolation: 'isolate',
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {count > 0 &&
        slides.map((slide, slideIndex) => (
          <div
            key={slide.url}
            aria-hidden={slideIndex === index ? undefined : true}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: -2,
              opacity: slideIndex === index ? 1 : 0,
              transition: 'opacity 400ms ease',
            }}
          >
            {/* Plain img, not next/image: these are tenant-supplied URLs from any host,
                so they cannot go through the optimiser's allow-list. Explicit width and
                height keep layout stable, and loading is eager only for the first. */}
            <img
              src={slide.url}
              alt={slide.alt}
              width={1200}
              height={800}
              loading={slideIndex === 0 ? 'eager' : 'lazy'}
              decoding="async"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          </div>
        ))}

      {/*
        The scrim, weighted to the bottom where the title sits. Without it white text on a
        bright photo is unreadable, and the brightness of a tenant photo is not ours to
        control.
      */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: -1,
          background:
            'linear-gradient(180deg, rgba(20,12,4,0.46) 0%, rgba(20,12,4,0.20) 32%, rgba(20,12,4,0.58) 70%, rgba(20,12,4,0.88) 100%)',
        }}
      />

      {/* Top row: the wordmark on a landing hero, a back control on a menu hero. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        {variant === 'title' && backHref !== undefined ? (
          <a
            href={backHref}
            aria-label="Back"
            className="sf-focus"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: '2.25rem',
              height: '2.25rem',
              borderRadius: '50%',
              background: 'var(--sf-surface)',
              color: 'var(--sf-text)',
              textDecoration: 'none',
              border: '1px solid var(--sf-border)',
            }}
          >
            <IconChevronLeft size={18} />
          </a>
        ) : logoUrl !== undefined && logoUrl !== null && logoUrl !== '' ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.25rem 0.5rem',
              borderRadius: '0.75rem',
              background: 'rgba(255,255,255,0.92)',
            }}
          >
            {/* Tenant-supplied URL, so a plain img (not the optimiser). */}
            <img
              src={logoUrl}
              alt={wordmark ?? 'Business logo'}
              width={120}
              height={40}
              style={{ height: '2.25rem', width: 'auto', maxWidth: '9rem', objectFit: 'contain', display: 'block' }}
            />
          </span>
        ) : (
          <span
            style={{
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
              letterSpacing: '0.01em',
              lineHeight: 1,
            }}
          >
            {wordmark ?? ''}
          </span>
        )}

        {/*
          The menu hero's top row is a back control on the left; the business mark sits
          beside it so the logo (or the name when no logo is set) is still visible on the
          menu page, not only on the landing page.
        */}
        {variant === 'title' && backHref !== undefined && wordmark !== undefined && wordmark !== '' && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginRight: 'auto',
              paddingLeft: '0.5rem',
            }}
          >
            {logoUrl !== undefined && logoUrl !== null && logoUrl !== '' ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '0.25rem 0.5rem',
                  borderRadius: '0.75rem',
                  background: 'rgba(255,255,255,0.92)',
                }}
              >
                <img
                  src={logoUrl}
                  alt={wordmark}
                  width={120}
                  height={40}
                  style={{ height: '2rem', width: 'auto', maxWidth: '8rem', objectFit: 'contain', display: 'block' }}
                />
              </span>
            ) : (
              <span
                style={{
                  fontFamily: 'var(--font-display), Georgia, serif',
                  fontSize: '1.125rem',
                  fontWeight: 700,
                  letterSpacing: '0.01em',
                  lineHeight: 1,
                  textShadow: '0 1px 12px rgba(0,0,0,0.4)',
                }}
              >
                {wordmark}
              </span>
            )}
          </span>
        )}

        {count > 1 && tall && <Dots count={count} index={index} onGo={goTo} />}
      </div>

      {/* Headline block. */}
      <div
        style={{
          display: 'grid',
          gap: '0.375rem',
          maxWidth: '30rem',
          marginTop: tall ? '1rem' : '0.625rem',
        }}
      >
        {eyebrow !== undefined && eyebrow !== '' && (
          <p
            style={{
              margin: 0,
              fontSize: '0.6875rem',
              fontWeight: 700,
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              opacity: 0.9,
            }}
          >
            {eyebrow}
          </p>
        )}
        <h1
          style={{
            margin: 0,
            fontFamily: 'var(--font-display), Georgia, serif',
            fontSize: tall ? 'clamp(2rem, 8.5vw, 2.75rem)' : 'clamp(1.625rem, 7vw, 2rem)',
            lineHeight: 1.05,
            fontWeight: 700,
            letterSpacing: '-0.015em',
            textShadow: '0 1px 24px rgba(0,0,0,0.4)',
          }}
        >
          {headline}
        </h1>
        {body !== undefined && body !== '' && (
          <p
            style={{
              margin: '0.25rem 0 0',
              fontSize: '0.9375rem',
              lineHeight: 1.5,
              opacity: 0.94,
              maxWidth: '26rem',
            }}
          >
            {body}
          </p>
        )}

        {action !== undefined && (
          <a
            href={action.href}
            className="sf-focus"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              justifySelf: 'start',
              marginTop: '0.875rem',
              padding: '0.8125rem 1.25rem',
              borderRadius: '999px',
              background: 'var(--sf-accent)',
              color: '#ffffff',
              fontSize: '0.9375rem',
              fontWeight: 700,
              textDecoration: 'none',
              boxShadow: '0 6px 20px rgba(20,12,4,0.32)',
            }}
          >
            {action.label}
            <IconChevronRight size={17} />
          </a>
        )}
      </div>

      {children}

      {count > 1 && (
        <>
          <p
            aria-live="polite"
            style={{
              position: 'absolute',
              width: 1,
              height: 1,
              overflow: 'hidden',
              clip: 'rect(0 0 0 0)',
              whiteSpace: 'nowrap',
            }}
          >
            Slide {index + 1} of {count}
          </p>
          {!tall && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: '2.5rem',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <Dots count={count} index={index} onGo={goTo} />
            </div>
          )}
        </>
      )}
    </header>
  );
}

function Dots({
  count,
  index,
  onGo,
}: {
  count: number;
  index: number;
  onGo: (next: number) => void;
}) {
  return (
    <div style={{ display: 'flex', gap: '0.3125rem' }}>
      {Array.from({ length: count }, (_, slideIndex) => (
        <button
          key={slideIndex}
          type="button"
          onClick={() => onGo(slideIndex)}
          aria-label={`Show photo ${slideIndex + 1} of ${count}`}
          aria-current={slideIndex === index ? 'true' : undefined}
          className="sf-focus"
          style={{
            width: slideIndex === index ? '1.5rem' : '0.4375rem',
            height: '0.4375rem',
            padding: 0,
            border: 'none',
            borderRadius: '999px',
            cursor: 'pointer',
            background: slideIndex === index ? '#ffffff' : 'rgba(255,255,255,0.5)',
            transition: 'width 250ms ease, background 250ms ease',
          }}
        />
      ))}
    </div>
  );
}
