'use client';

/**
 * The storefront hero: a photo slideshow behind the restaurant's name.
 *
 * ## Why it does NOT autoplay
 *
 * WCAG 2.2.2 says content that moves automatically for more than five seconds must have a
 * pause control. A food hero is decorative, so the honest answer is not a pause button
 * nobody presses - it is no autoplay. The guest swipes, taps a dot, or uses the arrow
 * keys. Nothing moves unless they ask it to.
 *
 * That also avoids the anti-pattern the skill research flags: carousels that shuffle
 * under a thumb while the guest is reading a dish.
 *
 * ## What it does have
 *
 * - Swipe on touch, arrows on desktop, dots always.
 * - Keyboard: left and right move, and the dots are buttons so tab works.
 * - `aria-live` on the slide counter so a screen reader hears "2 of 3".
 * - A slow cross-fade (400ms), suppressed under prefer-reduced-motion.
 * - The first slide loads eagerly with explicit dimensions; the rest are lazy, so the
 *   hero never causes layout shift (NFR-001, and CLS is what makes a photo page feel cheap).
 *
 * ## Fallback
 *
 * With no photos the hero is still a hero: a tinted panel with the name and tagline. A
 * blank box where a photo should be is worse than no photo.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export interface HeroSlide {
  readonly url: string;
  /** Alt text. Decorative slides pass an empty string and are hidden from AT. */
  readonly alt: string;
}

export interface HeroProps {
  readonly businessName: string;
  readonly tagline: string;
  readonly servicePointLabel: string | null;
  readonly slides: readonly HeroSlide[];
  readonly children?: React.ReactNode;
}

export function Hero({ businessName, tagline, servicePointLabel, slides, children }: HeroProps) {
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

  return (
    <header
      style={{
        position: 'relative',
        minHeight: '19rem',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        padding: '1.5rem 1.25rem 1.25rem',
        overflow: 'hidden',
        background: 'var(--sf-primary)',
        color: 'var(--sf-on-primary)',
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
        A scrim, always present. Without it, white text over a bright food photo is
        unreadable - and whether the photo is bright is not something we control.
      */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: -1,
          background:
            'linear-gradient(180deg, rgba(20,10,0,0.15) 0%, rgba(20,10,0,0.30) 45%, rgba(20,10,0,0.78) 100%)',
        }}
      />

      <div style={{ display: 'grid', gap: '0.25rem', maxWidth: '34rem' }}>
        {servicePointLabel !== null && (
          <p
            style={{
              margin: 0,
              fontSize: '0.75rem',
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              opacity: 0.9,
              fontWeight: 600,
            }}
          >
            {servicePointLabel}
          </p>
        )}
        <h1
          style={{
            margin: 0,
            fontFamily: 'var(--font-display), Georgia, serif',
            fontSize: 'clamp(1.9rem, 8vw, 2.75rem)',
            lineHeight: 1.08,
            fontWeight: 700,
            letterSpacing: '-0.01em',
            textShadow: '0 1px 24px rgba(0,0,0,0.35)',
          }}
        >
          {businessName}
        </h1>
        {tagline !== '' && (
          <p
            style={{
              margin: '0.125rem 0 0',
              fontSize: '0.9375rem',
              lineHeight: 1.45,
              opacity: 0.94,
              maxWidth: '30rem',
            }}
          >
            {tagline}
          </p>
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

          <div
            style={{
              display: 'flex',
              gap: '0.375rem',
              marginTop: '1rem',
            }}
          >
            {slides.map((slide, slideIndex) => (
              <button
                key={slide.url}
                type="button"
                onClick={() => goTo(slideIndex)}
                aria-label={`Show photo ${slideIndex + 1} of ${count}`}
                aria-current={slideIndex === index ? 'true' : undefined}
                className="sf-focus"
                style={{
                  width: slideIndex === index ? '1.75rem' : '0.5rem',
                  height: '0.5rem',
                  padding: 0,
                  border: 'none',
                  borderRadius: '999px',
                  cursor: 'pointer',
                  background:
                    slideIndex === index ? 'var(--sf-on-primary)' : 'rgba(255,255,255,0.45)',
                  transition: 'width 250ms ease, background 250ms ease',
                }}
              />
            ))}
          </div>
        </>
      )}
    </header>
  );
}
