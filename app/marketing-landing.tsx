/**
 * Platform marketing landing page (order.vhm.ng).
 *
 * ## Why this page exists
 *
 * A business owner's first landing is `order.vhm.ng` — before they ever hear about
 * `/signup`. An empty heading there makes a real product look like a placeholder. This
 * page tells the story in one screen and pushes the visitor to the signup request.
 *
 * ## Visual direction (ui-ux-pro-max: vibrant and block-based, warm brand)
 *
 * - Deep navy hero with slowly drifting emerald/gold glow blobs and the official VHM
 *   mascot floating beside a real, generated QR card.
 * - The official Village Headmaster crest is the brand mark in the nav and footer.
 * - Warm cream body sections with serif display headings; emerald and gold accents
 *   sampled from the crest.
 * - Motion is CSS-only (fade-up on load, float, blob drift, pulse, marquee) and fully
 *   disabled under `prefers-reduced-motion`; content never depends on animation.
 *
 * ## What belongs to whom
 *
 * This is the PLATFORM's own page, so it carries the Village Headmaster crest. A
 * business's own pages use that business's logo, with VHM only in the
 * "Powered by Village Headmaster" footer.
 */

import Link from 'next/link';
import { qrSvg } from '@/lib/qr';
import { InstallPrompt } from '@/components/install-prompt';

const NAVY = '#0e1925';
const NAVY_SOFT = '#16283a';
const CREAM = '#f8f3eb';
const SURFACE = '#ffffff';
const BORDER = '#e9e0d2';
const INK = '#1e160c';
const INK_MUTED = '#5c503d';
const INK_SOFT = '#8a7a62';
const EMERALD = '#2f9e6a';
const EMERALD_DEEP = '#1f6f4a';
const GOLD = '#c9a227';
const GOLD_SOFT = '#e8cf7a';
const SANS = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';

const DEMO_QR_URL = 'https://order.vhm.ng/zema/t/0e1bd72834facd6072b30efe171dfb3e';

export function MarketingLanding() {
  return (
    <main
      style={{
        minHeight: '100svh',
        background: CREAM,
        color: INK,
        fontFamily: SANS,
        lineHeight: 1.5,
        overflowX: 'hidden',
      }}
    >
      <style>{`
        @keyframes ml-fade-up {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes ml-float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-12px); }
        }
        @keyframes ml-drift-a {
          0%, 100% { transform: translate(0, 0) scale(1); }
          50% { transform: translate(24px, -18px) scale(1.08); }
        }
        @keyframes ml-drift-b {
          0%, 100% { transform: translate(0, 0) scale(1); }
          50% { transform: translate(-20px, 16px) scale(1.06); }
        }
        @keyframes ml-pulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(47, 158, 106, 0.45); }
          70% { box-shadow: 0 0 0 10px rgba(47, 158, 106, 0); }
        }
        @keyframes ml-marquee {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
        .ml-fade { animation: ml-fade-up 700ms ease both; }
        .ml-fade-1 { animation-delay: 80ms; }
        .ml-fade-2 { animation-delay: 160ms; }
        .ml-fade-3 { animation-delay: 240ms; }
        .ml-float { animation: ml-float 5.5s ease-in-out infinite; }
        .ml-blob-a { animation: ml-drift-a 11s ease-in-out infinite; }
        .ml-blob-b { animation: ml-drift-b 14s ease-in-out infinite; }
        .ml-pulse { animation: ml-pulse 2.6s ease-out infinite; }
        .ml-marquee { animation: ml-marquee 26s linear infinite; }
        .ml-card { transition: transform 200ms ease, box-shadow 200ms ease; }
        .ml-card:hover { transform: translateY(-4px); box-shadow: 0 18px 40px rgba(14, 25, 37, 0.12); }
        .ml-btn { transition: transform 160ms ease, background-color 200ms ease, box-shadow 200ms ease; }
        .ml-btn:hover { transform: translateY(-2px); box-shadow: 0 12px 24px rgba(14, 25, 37, 0.18); }
        .ml-link { transition: color 200ms ease; }
        .ml-link:hover { color: ${EMERALD}; }
        @media (prefers-reduced-motion: reduce) {
          .ml-fade, .ml-float, .ml-blob-a, .ml-blob-b, .ml-pulse, .ml-marquee {
            animation: none !important;
          }
          .ml-card, .ml-btn, .ml-link { transition: none !important; }
        }
      `}</style>

      <a
        href="#signup-cta"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: '0.5rem',
          padding: '0.5rem 0.75rem',
          background: NAVY,
          color: '#fff',
          borderRadius: 6,
          fontSize: '0.875rem',
          zIndex: 100,
        }}
      >
        Skip to sign up
      </a>

      {/* -- Nav -------------------------------------------------------------- */}
      <header
        style={{
          maxWidth: '72rem',
          margin: '0 auto',
          padding: '1.125rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <Link
          href="/"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.625rem', textDecoration: 'none', color: INK }}
        >
          {/* Official Village Headmaster crest - the platform's brand mark. */}
          <img
            src="/brand/EmeraldgreenCrest_Logo_icon.webp"
            alt="Village Headmaster"
            width={40}
            height={40}
            style={{ width: '2.5rem', height: '2.5rem', objectFit: 'contain', display: 'block' }}
          />
          <span style={{ display: 'grid', lineHeight: 1.1 }}>
            <span style={{ fontSize: '1rem', fontWeight: 700, letterSpacing: '-0.01em' }}>Village Headmaster</span>
            <span style={{ fontSize: '0.75rem', color: INK_SOFT, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              Orders
            </span>
          </span>
        </Link>

        <nav style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', fontSize: '0.875rem' }}>
          <a href="#how-it-works" className="ml-link" style={{ color: INK_MUTED, textDecoration: 'none' }}>
            How it works
          </a>
          <a href="#who-its-for" className="ml-link" style={{ color: INK_MUTED, textDecoration: 'none' }}>
            Who it is for
          </a>
          <Link
            href="/signup"
            className="ml-btn"
            style={{
              padding: '0.5625rem 0.9375rem',
              borderRadius: 8,
              background: NAVY,
              color: '#fff',
              textDecoration: 'none',
              fontWeight: 600,
            }}
          >
            Get started
          </Link>
        </nav>
      </header>

      {/* -- Hero ------------------------------------------------------------- */}
      <section
        aria-labelledby="hero-heading"
        style={{
          position: 'relative',
          background: NAVY,
          color: '#fff',
          marginTop: '0.5rem',
          overflow: 'hidden',
        }}
      >
        {/* Drifting glow blobs */}
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <div
            className="ml-blob-a"
            style={{
              position: 'absolute',
              top: '-10%',
              right: '6%',
              width: '34rem',
              height: '34rem',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(47,158,106,0.42) 0%, rgba(47,158,106,0) 68%)',
              filter: 'blur(10px)',
            }}
          />
          <div
            className="ml-blob-b"
            style={{
              position: 'absolute',
              bottom: '-24%',
              left: '-6%',
              width: '30rem',
              height: '30rem',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(201,162,39,0.30) 0%, rgba(201,162,39,0) 68%)',
              filter: 'blur(10px)',
            }}
          />
        </div>

        <div
          style={{
            position: 'relative',
            maxWidth: '72rem',
            margin: '0 auto',
            padding: '3rem 1.25rem 3.25rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(19rem, 1fr))',
            gap: '2.5rem',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'grid', gap: '1rem' }}>
            <p
              className="ml-fade"
              style={{
                margin: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '0.75rem',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: GOLD_SOFT,
              }}
            >
              <span aria-hidden="true" style={{ width: '1.5rem', height: 2, background: GOLD_SOFT, display: 'inline-block' }} />
              QR ordering for hospitality
            </p>

            <h1
              id="hero-heading"
              className="ml-fade ml-fade-1"
              style={{
                margin: 0,
                fontFamily: SERIF,
                fontSize: 'clamp(2.125rem, 5.4vw, 3.375rem)',
                lineHeight: 1.05,
                letterSpacing: '-0.02em',
                fontWeight: 700,
              }}
            >
              Every guest orders.
              <span style={{ display: 'block', color: GOLD_SOFT }}>One board shows your staff everything.</span>
            </h1>

            <p
              className="ml-fade ml-fade-2"
              style={{ margin: 0, fontSize: '1.0625rem', lineHeight: 1.6, color: '#d7e0e6', maxWidth: '34rem' }}
            >
              Your guest scans the QR at their table, room or court, browses your menu and pays online. The
              order goes straight to the right station - kitchen for food, bar for drinks - and your staff
              move it along a live board. No app to download.
            </p>

            <div className="ml-fade ml-fade-3" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
              <Link
                href="/signup"
                className="ml-btn"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  padding: '0.9375rem 1.4375rem',
                  borderRadius: 10,
                  background: EMERALD,
                  color: '#fff',
                  textDecoration: 'none',
                  fontSize: '1rem',
                  fontWeight: 700,
                }}
              >
                Get your business online
              </Link>
              <a
                href="#how-it-works"
                className="ml-btn"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '0.9375rem 1.25rem',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.28)',
                  color: '#fff',
                  textDecoration: 'none',
                  fontSize: '1rem',
                  fontWeight: 600,
                }}
              >
                See how it works
              </a>
            </div>

            <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: '#9fb0bb' }}>
              No app. No commission on the food you sell. Set up for you by hand, usually within a day.
            </p>
          </div>

          {/* Mascot + QR card */}
          <div style={{ position: 'relative', display: 'grid', placeItems: 'center', minHeight: '20rem' }}>
            <div
              className="ml-float"
              style={{ position: 'relative', width: 'min(21rem, 78vw)', maxWidth: '100%' }}
            >
              <img
                src="/brand/mascot-wave.webp"
                alt="The Village Headmaster mascot waving"
                width={507}
                height={760}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  filter: 'drop-shadow(0 28px 40px rgba(0,0,0,0.38))',
                }}
              />
            </div>

            {/* Real QR card overlapping the mascot */}
            <div
              className="ml-card"
              style={{
                position: 'absolute',
                right: '0.25rem',
                bottom: '0.25rem',
                background: '#fff',
                color: INK,
                borderRadius: 14,
                padding: '0.75rem',
                boxShadow: '0 20px 44px rgba(0,0,0,0.32)',
                display: 'grid',
                gap: '0.375rem',
                justifyItems: 'center',
                width: '9.5rem',
              }}
            >
              <div
                aria-hidden="true"
                style={{ width: '7.5rem', height: '7.5rem' }}
                dangerouslySetInnerHTML={{ __html: qrSvg(DEMO_QR_URL, { dark: NAVY, size: 120 }) }}
              />
              <span style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: INK_SOFT }}>
                Scan to order
              </span>
            </div>

            {/* Floating "new order" pill */}
            <div
              className="ml-pulse"
              style={{
                position: 'absolute',
                top: '0.25rem',
                left: '0',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.4375rem 0.75rem',
                borderRadius: 999,
                background: '#fff',
                color: INK,
                fontSize: '0.75rem',
                fontWeight: 700,
                boxShadow: '0 10px 22px rgba(0,0,0,0.22)',
              }}
            >
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: EMERALD }} />
              New order - Table 4
            </div>
          </div>
        </div>
      </section>

      {/* -- Marquee ---------------------------------------------------------- */}
      <div
        aria-hidden="true"
        style={{
          background: NAVY_SOFT,
          color: '#cfe0d8',
          overflow: 'hidden',
          padding: '0.75rem 0',
          borderTop: '1px solid rgba(255,255,255,0.06)',
        }}
      >
        <div
          className="ml-marquee"
          style={{
            display: 'flex',
            width: 'max-content',
            gap: '2rem',
            fontSize: '0.8125rem',
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            fontWeight: 600,
          }}
        >
          {[0, 1].map((copy) => (
            <div key={copy} style={{ display: 'flex', gap: '2rem' }}>
              {[
                'Restaurants',
                'Bars',
                'Hotels',
                'Courts & events',
                'Cafes',
                'Lounges',
                'Canteens',
                'Room service',
              ].map((label) => (
                <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: '2rem' }}>
                  {label}
                  <span style={{ color: GOLD }} aria-hidden="true">
                    &bull;
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* -- How it works ----------------------------------------------------- */}
      <section id="how-it-works" aria-labelledby="how-heading" style={{ maxWidth: '72rem', margin: '0 auto', padding: '3.25rem 1.25rem 1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))', gap: '2rem', alignItems: 'center' }}>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <h2
              id="how-heading"
              style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.625rem, 3.2vw, 2.25rem)', letterSpacing: '-0.01em', lineHeight: 1.1 }}
            >
              From scan to served in four steps
            </h2>
            <p style={{ margin: 0, fontSize: '1rem', lineHeight: 1.6, color: INK_MUTED, maxWidth: '30rem' }}>
              One QR code per venue, a menu that is yours, and a board that tells staff exactly what to
              make and where to carry it.
            </p>
          </div>
          <div style={{ display: 'grid', placeItems: 'center' }}>
            <img
              src="/brand/mascot-thumbsUp.webp"
              alt=""
              width={507}
              height={760}
              style={{ width: 'min(13rem, 52vw)', height: 'auto', display: 'block' }}
            />
          </div>
        </div>

        <ol
          style={{
            listStyle: 'none',
            margin: '1.5rem 0 0',
            padding: 0,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))',
            gap: '1rem',
          }}
        >
          <Step n={1} title="Guest scans" body="One QR code per venue. Print the same code as many times as you like and place it on tables, walls or a reception desk." />
          <Step n={2} title="Menu, table, cart" body="The venue's menu opens. If the venue uses tables, the guest picks theirs before ordering." />
          <Step n={3} title="Pays online" body="Checkout goes to Paystack. The order only reaches the kitchen once the payment is confirmed." />
          <Step n={4} title="Staff serve" body="The order splits into station tickets - kitchen for food, bar for drinks. Your team accept, prepare and serve on a live board." />
        </ol>
      </section>

      {/* -- Who it is for ---------------------------------------------------- */}
      <section id="who-its-for" aria-labelledby="who-heading" style={{ maxWidth: '72rem', margin: '0 auto', padding: '2.5rem 1.25rem' }}>
        <h2
          id="who-heading"
          style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.625rem, 3.2vw, 2.25rem)', letterSpacing: '-0.01em', lineHeight: 1.1 }}
        >
          Built for any business that takes orders at a place
        </h2>

        <div style={{ marginTop: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(13rem, 1fr))', gap: '1rem' }}>
          <VenueKind
            icon={<ForkIcon />}
            title="Restaurants"
            body="Table numbers, dish photos, variants and modifiers. Food tickets go to the kitchen."
          />
          <VenueKind
            icon={<GlassIcon />}
            title="Bars"
            body="Drinks-only menus, bar-station tickets for the bartender, and a room to order from in front of the guest."
          />
          <VenueKind
            icon={<BedIcon />}
            title="Hotels"
            body="Rooms and a reception desk - no table numbers needed. Guests order from their room."
          />
          <VenueKind
            icon={<BallIcon />}
            title="Courts & events"
            body="One QR on the wall, no tables at all. Orders land with whoever is on duty."
          />
        </div>

        <div style={{ marginTop: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))', gap: '1rem' }}>
          <Feature title="One QR per venue" body="Not per table. Print it once and place it wherever guests are - tables, a wall, a desk." />
          <Feature title="Station routing" body="Assign staff to the bar or the kitchen, and each person sees only their station's orders on the board." />
          <Feature title="Flexible permissions" body="Give each staff member exactly what they need. A manager can oversee without touching prices." />
          <Feature title="Paid before the kitchen" body="No cash at the table. Every order is paid online, then confirmed before it reaches your staff." />
        </div>
      </section>

      {/* -- What you get ----------------------------------------------------- */}
      <section aria-labelledby="get-heading" style={{ maxWidth: '72rem', margin: '0 auto', padding: '2.5rem 1.25rem' }}>
        <div
          style={{
            background: SURFACE,
            border: `1px solid ${BORDER}`,
            borderRadius: 18,
            padding: '1.875rem',
            display: 'grid',
            gap: '1.5rem',
            alignItems: 'start',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
            <img
              src="/brand/GoldCrest_Logo_icon.webp"
              alt=""
              width={56}
              height={56}
              style={{ width: '3.5rem', height: '3.5rem', objectFit: 'contain', display: 'block' }}
            />
            <h2
              id="get-heading"
              style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.375rem, 3vw, 1.75rem)', letterSpacing: '-0.01em', lineHeight: 1.15 }}
            >
              Everything your business needs to start, set up for you
            </h2>
          </div>

          <ul
            style={{
              margin: 0,
              padding: 0,
              listStyle: 'none',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))',
              gap: '0.75rem',
              fontSize: '0.9375rem',
              color: INK_MUTED,
            }}
          >
            <Tick>A customer site at your own address, branded in your colours</Tick>
            <Tick>Your full menu with photos, variants and add-ons</Tick>
            <Tick>One QR code per venue, printable and replaceable</Tick>
            <Tick>Station routing so orders reach the right person</Tick>
            <Tick>A live order board on any tablet or phone</Tick>
            <Tick>Staff accounts with flexible per-person permissions</Tick>
          </ul>
        </div>
      </section>

      {/* -- FAQ -------------------------------------------------------------- */}
      <section aria-labelledby="faq-heading" style={{ maxWidth: '72rem', margin: '0 auto', padding: '2.5rem 1.25rem' }}>
        <h2
          id="faq-heading"
          style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.625rem, 3.2vw, 2.25rem)', letterSpacing: '-0.01em', lineHeight: 1.1 }}
        >
          Questions business owners ask
        </h2>

        <dl style={{ margin: '1.5rem 0 0', display: 'grid', gap: '0.875rem', maxWidth: '46rem' }}>
          <Faq q="Do my customers need to install an app?">
            No. They scan the QR and their phone&apos;s browser opens your menu. No download, no sign-up.
          </Faq>
          <Faq q="How do payments work?">
            Guests pay online through Paystack at checkout. The order only reaches your staff once the
            payment is confirmed, so your kitchen never cooks against money that has not arrived.
          </Faq>
          <Faq q="What does it cost?">
            A small commission on paid orders, capped per order, with no charge on the platform fee or
            tax. Tell us about your business and we will walk you through the numbers.
          </Faq>
          <Faq q="Can I have more than one venue?">
            Yes. A restaurant, a bar, a hotel and a court can all live under one business, each with its
            own venue page, menu and QR code.
          </Faq>
          <Faq q="Can my staff each see only their own orders?">
            Yes. Assign a bartender to the Bar station and a cook to the Kitchen, and each person&apos;s
            board shows only the tickets for their station.
          </Faq>
        </dl>
      </section>

      {/* -- Final CTA -------------------------------------------------------- */}
      <section id="signup-cta" aria-labelledby="cta-heading" style={{ maxWidth: '72rem', margin: '0 auto', padding: '2.5rem 1.25rem 3.5rem' }}>
        <div
          style={{
            position: 'relative',
            background: NAVY,
            color: '#fff',
            borderRadius: 20,
            padding: '2.25rem 1.875rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))',
            gap: '1.5rem',
            alignItems: 'center',
            overflow: 'hidden',
          }}
        >
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            <div
              className="ml-blob-a"
              style={{
                position: 'absolute',
                top: '-40%',
                right: '-6%',
                width: '26rem',
                height: '26rem',
                borderRadius: '50%',
                background: 'radial-gradient(circle, rgba(47,158,106,0.40) 0%, rgba(47,158,106,0) 68%)',
                filter: 'blur(8px)',
              }}
            />
          </div>

          <div style={{ position: 'relative', display: 'grid', gap: '0.875rem', justifyItems: 'start' }}>
            <h2
              id="cta-heading"
              style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.625rem, 3.5vw, 2.25rem)', letterSpacing: '-0.01em', lineHeight: 1.1 }}
            >
              Ready to take your first order?
            </h2>
            <p style={{ margin: 0, fontSize: '1rem', color: '#d7e0e6', maxWidth: '34rem' }}>
              Tell us about your business. We review every request by hand and set your customer site up
              for you - usually within a day.
            </p>
            <Link
              href="/signup"
              className="ml-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                marginTop: '0.5rem',
                padding: '0.9375rem 1.5rem',
                borderRadius: 10,
                background: EMERALD,
                color: '#fff',
                textDecoration: 'none',
                fontSize: '1rem',
                fontWeight: 700,
              }}
            >
              Request your customer site
            </Link>
            <p style={{ margin: 0, fontSize: '0.8125rem', color: '#9fb0bb' }}>
              Already have an account?{' '}
              <Link href="/login" style={{ color: '#fff', textDecoration: 'underline' }}>
                Sign in
              </Link>
            </p>
          </div>

          <div style={{ position: 'relative', display: 'grid', placeItems: 'center' }}>
            <img
              src="/brand/mascot-celebrate.webp"
              alt=""
              width={507}
              height={760}
              style={{ width: 'min(12rem, 46vw)', height: 'auto', display: 'block', filter: 'drop-shadow(0 18px 28px rgba(0,0,0,0.35))' }}
            />
          </div>
        </div>
      </section>

      {/* -- Footer ----------------------------------------------------------- */}
      <footer style={{ borderTop: `1px solid ${BORDER}`, padding: '1.5rem 1.25rem 2rem' }}>
        <div
          style={{
            maxWidth: '72rem',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            fontSize: '0.8125rem',
            color: INK_SOFT,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.625rem' }}>
            <img
              src="/brand/EmeraldgreenCrest_Logo_icon.webp"
              alt="Village Headmaster"
              width={28}
              height={28}
              style={{ width: '1.75rem', height: '1.75rem', objectFit: 'contain', display: 'block' }}
            />
            Powered by <strong style={{ color: INK }}>Village Headmaster</strong>
          </span>
          <span style={{ display: 'flex', gap: '1rem' }}>
            <Link href="/signup" className="ml-link" style={{ color: INK_SOFT, textDecoration: 'none' }}>
              Get started
            </Link>
            <Link href="/login" className="ml-link" style={{ color: INK_SOFT, textDecoration: 'none' }}>
              Sign in
            </Link>
          </span>
        </div>
      </footer>
      <InstallPrompt />
    </main>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <li
      className="ml-card"
      style={{
        background: SURFACE,
        border: `1px solid ${BORDER}`,
        borderRadius: 16,
        padding: '1.25rem',
        display: 'grid',
        gap: '0.5rem',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'grid',
          placeItems: 'center',
          width: '2.25rem',
          height: '2.25rem',
          borderRadius: 999,
          background: '#eaf5ee',
          color: EMERALD_DEEP,
          fontWeight: 700,
          fontSize: '0.9375rem',
        }}
      >
        {n}
      </span>
      <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700 }}>{title}</h3>
      <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.55, color: INK_MUTED }}>{body}</p>
    </li>
  );
}

function VenueKind({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div
      className="ml-card"
      style={{
        background: SURFACE,
        border: `1px solid ${BORDER}`,
        borderRadius: 16,
        padding: '1.25rem',
        display: 'grid',
        gap: '0.5rem',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'grid',
          placeItems: 'center',
          width: '2.5rem',
          height: '2.5rem',
          borderRadius: 12,
          background: NAVY,
          color: GOLD_SOFT,
        }}
      >
        {icon}
      </span>
      <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
      <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.55, color: INK_MUTED }}>{body}</p>
    </div>
  );
}

function Feature({ title, body }: { title: string; body: string }) {
  return (
    <div style={{ display: 'grid', gap: '0.25rem' }}>
      <h3 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>{title}</h3>
      <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.55, color: INK_MUTED }}>{body}</p>
    </div>
  );
}

function Tick({ children }: { children: React.ReactNode }) {
  return (
    <li style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
      <svg
        width="16"
        height="16"
        viewBox="0 0 20 20"
        fill="none"
        stroke={EMERALD}
        strokeWidth="2"
        aria-hidden="true"
        style={{ flexShrink: 0, marginTop: '0.2rem' }}
      >
        <path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{children}</span>
    </li>
  );
}

function Faq({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        background: SURFACE,
        border: `1px solid ${BORDER}`,
        borderRadius: 14,
        padding: '1rem 1.125rem',
      }}
    >
      <dt style={{ fontWeight: 700, fontSize: '0.9375rem' }}>{q}</dt>
      <dd style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', lineHeight: 1.55, color: INK_MUTED }}>
        {children}
      </dd>
    </div>
  );
}

/* -- Inline icons (crisp at any size, no image request) --------------------- */

function ForkIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M5 3v4M9 3v4" />
      <path d="M17 3c-1.6 1.6-2 4-2 7h2v11" />
    </svg>
  );
}

function GlassIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 4h14l-7 8z" />
      <path d="M12 12v8M8 20h8" />
    </svg>
  );
}

function BedIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 18v-7h18v7M3 18h18M5 11V7h5v4M12 11V7h5v4" />
    </svg>
  );
}

function BallIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
    </svg>
  );
}
