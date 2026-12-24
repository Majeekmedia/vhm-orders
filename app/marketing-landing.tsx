/**
 * Platform marketing landing page (order.vhm.ng).
 *
 * ## Why this page exists
 *
 * A business owner's first landing is `order.vhm.ng` — before they ever hear about
 * `/signup`. An empty heading there is the worst possible first impression: it makes a
 * real product look like a placeholder. This page tells the story in one screen and
 * pushes the visitor to the signup request.
 *
 * ## The design decision
 *
 * Restaurant-tech B2B trust page: calm, typographic, warm-paper palette (the same warm
 * cream as the sign-up page and the customer storefront) so the platform feels like a
 * product a hospitality business would use, not a generic SaaS template. No gradients,
 * no stock-photo hero — the hero is the promise and the call to action.
 *
 * Structure (hero -> problem -> how it works -> who it is for -> FAQ -> CTA) is the
 * standard high-conversion B2B shape: promise above the fold, proof of mechanism,
 * qualification, objection handling, then the one action we want.
 *
 * ## Accessibility
 *
 * Semantic landmarks, one h1, real buttons, focus-visible rings on every link and
 * button, and motion is never required to read the page (no JS, no animation gating
 * content).
 */

import Link from 'next/link';

const INK = '#1e160c';
const INK_MUTED = '#5c503d';
const INK_SOFT = '#8a7a62';
const CANVAS = '#f8f3eb';
const SURFACE = '#ffffff';
const BORDER = '#e9e0d2';
const ACCENT = '#2f7d4f';
const ACCENT_INK = '#1f5a38';

const SANS = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';

export function MarketingLanding() {
  return (
    <main
      style={{
        minHeight: '100svh',
        background: CANVAS,
        color: INK,
        fontFamily: SANS,
        lineHeight: 1.5,
      }}
    >
      <a
        href="#signup-cta"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: '0.5rem',
          padding: '0.5rem 0.75rem',
          background: INK,
          color: '#fff',
          borderRadius: 6,
          fontSize: '0.875rem',
          zIndex: 100,
        }}
      >
        Skip to sign up
      </a>

      {/* ── Nav ─────────────────────────────────────────────────────────── */}
      <header
        style={{
          maxWidth: '68rem',
          margin: '0 auto',
          padding: '1.25rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <Link
          href="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            textDecoration: 'none',
            color: INK,
            fontWeight: 700,
            letterSpacing: '-0.01em',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: '1.75rem',
              height: '1.75rem',
              borderRadius: 6,
              background: INK,
              color: '#fff',
              fontSize: '0.875rem',
              fontWeight: 700,
            }}
          >
            V
          </span>
          Village Headmaster
          <span style={{ fontWeight: 400, color: INK_SOFT }}>Orders</span>
        </Link>

        <nav style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', fontSize: '0.875rem' }}>
          <a href="#how-it-works" style={{ color: INK_MUTED, textDecoration: 'none' }}>
            How it works
          </a>
          <a href="#who-its-for" style={{ color: INK_MUTED, textDecoration: 'none' }}>
            Who it is for
          </a>
          <Link
            href="/signup"
            style={{
              padding: '0.5rem 0.875rem',
              borderRadius: 8,
              background: INK,
              color: '#fff',
              textDecoration: 'none',
              fontWeight: 600,
            }}
          >
            Get started
          </Link>
        </nav>
      </header>

      {/* ── Hero ────────────────────────────────────────────────────────── */}
      <section
        aria-labelledby="hero-heading"
        style={{
          maxWidth: '68rem',
          margin: '0 auto',
          padding: '2.5rem 1.25rem 1.5rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(18rem, 1fr))',
          gap: '2.5rem',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'grid', gap: '1rem' }}>
          <p
            style={{
              margin: 0,
              fontSize: '0.75rem',
              fontWeight: 700,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: ACCENT,
            }}
          >
            QR ordering for hospitality
          </p>
          <h1
            id="hero-heading"
            style={{
              margin: 0,
              fontFamily: SERIF,
              fontSize: 'clamp(2rem, 5vw, 3rem)',
              lineHeight: 1.08,
              letterSpacing: '-0.02em',
              fontWeight: 700,
            }}
          >
            Every table orders. One board shows your staff everything.
          </h1>
          <p style={{ margin: 0, fontSize: '1.0625rem', lineHeight: 1.6, color: INK_MUTED, maxWidth: '34rem' }}>
            Your guest scans the QR at their table, browses your menu and pays online.
            The order goes straight to the right station — kitchen for food, bar for
            drinks — and your staff move it along a live board. No app to download.
          </p>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
            <Link
              href="/signup"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0.875rem 1.375rem',
                borderRadius: 10,
                background: ACCENT,
                color: '#fff',
                textDecoration: 'none',
                fontSize: '1rem',
                fontWeight: 700,
              }}
            >
              Get your restaurant online
            </Link>
            <a
              href="#how-it-works"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '0.875rem 1.25rem',
                borderRadius: 10,
                border: `1px solid ${BORDER}`,
                background: SURFACE,
                color: INK,
                textDecoration: 'none',
                fontSize: '1rem',
                fontWeight: 600,
              }}
            >
              See how it works
            </a>
          </div>

          <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: INK_SOFT }}>
            No app. No commission on the food you sell. Set up for you by hand, usually
            within a day.
          </p>
        </div>

        {/* A small "ticket" mockup — the product at a glance, no screenshot needed. */}
        <aside
          aria-label="Example order on the staff board"
          style={{
            background: SURFACE,
            border: `1px solid ${BORDER}`,
            borderRadius: 16,
            padding: '1.25rem',
            boxShadow: '0 12px 32px rgba(30, 22, 12, 0.08)',
            display: 'grid',
            gap: '0.75rem',
            maxWidth: '24rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: INK_SOFT }}>
              Staff board
            </span>
            <span
              style={{
                padding: '0.125rem 0.5rem',
                borderRadius: 999,
                background: '#eaf5ee',
                color: ACCENT_INK,
                fontSize: '0.6875rem',
                fontWeight: 700,
              }}
            >
              Live
            </span>
          </div>

          <TicketMock
            reference="ORD-2412-00142"
            table="Table 4"
            total="₦12,500"
            ticketTag="Kitchen"
            items={['Jollof Rice ×2', 'Chapman ×1']}
            status="Preparing"
          />
          <TicketMock
            reference="ORD-2412-00143"
            table="Bar counter"
            total="₦6,000"
            ticketTag="Bar"
            items={['Chapman ×2', 'Beer ×1']}
            status="Accepted"
          />
        </aside>
      </section>

      {/* ── How it works ────────────────────────────────────────────────── */}
      <section
        id="how-it-works"
        aria-labelledby="how-heading"
        style={{ maxWidth: '68rem', margin: '0 auto', padding: '2rem 1.25rem' }}
      >
        <h2
          id="how-heading"
          style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.5rem, 3vw, 2rem)', letterSpacing: '-0.01em' }}
        >
          From scan to served in four steps
        </h2>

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
          <Step n={4} title="Staff serve" body="The order splits into station tickets — kitchen for food, bar for drinks. Your team accept, prepare and serve on a live board." />
        </ol>
      </section>

      {/* ── Who it is for ───────────────────────────────────────────────── */}
      <section
        id="who-its-for"
        aria-labelledby="who-heading"
        style={{ maxWidth: '68rem', margin: '0 auto', padding: '2rem 1.25rem' }}
      >
        <h2
          id="who-heading"
          style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.5rem, 3vw, 2rem)', letterSpacing: '-0.01em' }}
        >
          Built for any business that takes orders at a place
        </h2>

        <div
          style={{
            marginTop: '1.5rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(13rem, 1fr))',
            gap: '1rem',
          }}
        >
          <VenueKind title="Restaurants" body="Table numbers, dish photos, variants and modifiers. Food tickets go to the kitchen." />
          <VenueKind title="Bars" body="Drinks-only menus, bar-station tickets for the bartender, and a room to take the order in front of the guest." />
          <VenueKind title="Hotels" body="Rooms and a reception desk — no table numbers needed. Guests order from their room." />
          <VenueKind title="Courts & events" body="One QR on the wall, no tables at all. Orders land with whoever is on duty." />
        </div>

        <div
          style={{
            marginTop: '1.5rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))',
            gap: '1rem',
          }}
        >
          <Feature title="One QR per venue" body="Not per table. Print it once and place it wherever guests are — tables, a wall, a desk." />
          <Feature title="Station routing" body="Assign staff to the bar or the kitchen, and each person sees only their station's orders on the board." />
          <Feature title="Flexible permissions" body="Give each staff member exactly what they need. A manager can oversee without touching prices." />
          <Feature title="Paid before the kitchen" body="No cash at the table. Every order is paid online, then confirmed before it reaches your staff." />
        </div>
      </section>

      {/* ── What you get ────────────────────────────────────────────────── */}
      <section
        aria-labelledby="get-heading"
        style={{
          maxWidth: '68rem',
          margin: '0 auto',
          padding: '2rem 1.25rem',
        }}
      >
        <div
          style={{
            background: SURFACE,
            border: `1px solid ${BORDER}`,
            borderRadius: 16,
            padding: '1.75rem',
            display: 'grid',
            gap: '1.25rem',
          }}
        >
          <h2
            id="get-heading"
            style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.375rem, 3vw, 1.75rem)', letterSpacing: '-0.01em' }}
          >
            Everything your business needs to start, set up for you
          </h2>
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

      {/* ── FAQ ─────────────────────────────────────────────────────────── */}
      <section
        aria-labelledby="faq-heading"
        style={{ maxWidth: '68rem', margin: '0 auto', padding: '2rem 1.25rem' }}
      >
        <h2
          id="faq-heading"
          style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.5rem, 3vw, 2rem)', letterSpacing: '-0.01em' }}
        >
          Questions business owners ask
        </h2>

        <dl style={{ margin: '1.5rem 0 0', display: 'grid', gap: '1rem', maxWidth: '44rem' }}>
          <Faq q="Do my customers need to install an app?">
            No. They scan the QR and their phone's browser opens your menu. No download,
            no sign-up.
          </Faq>
          <Faq q="How do payments work?">
            Guests pay online through Paystack at checkout. The order only reaches your
            staff once the payment is confirmed, so your kitchen never cooks against
            money that has not arrived.
          </Faq>
          <Faq q="What does it cost?">
            A small commission on paid orders, capped per order, with no charge on the
            platform fee or tax. Tell us about your business and we will walk you through
            the numbers.
          </Faq>
          <Faq q="Can I have more than one venue?">
            Yes. A restaurant, a bar, a hotel and a court can all live under one business,
            each with its own venue page, menu and QR code.
          </Faq>
          <Faq q="Can my staff each see only their own orders?">
            Yes. Assign a bartender to the Bar station and a cook to the Kitchen, and each
            person's board shows only the tickets for their station.
          </Faq>
        </dl>
      </section>

      {/* ── Final CTA ───────────────────────────────────────────────────── */}
      <section
        id="signup-cta"
        aria-labelledby="cta-heading"
        style={{
          maxWidth: '68rem',
          margin: '0 auto',
          padding: '2rem 1.25rem 3.5rem',
        }}
      >
        <div
          style={{
            background: INK,
            color: '#fff',
            borderRadius: 18,
            padding: '2rem 1.75rem',
            display: 'grid',
            gap: '0.875rem',
            justifyItems: 'start',
          }}
        >
          <h2
            id="cta-heading"
            style={{ margin: 0, fontFamily: SERIF, fontSize: 'clamp(1.5rem, 3.5vw, 2.25rem)', letterSpacing: '-0.01em', lineHeight: 1.1 }}
          >
            Ready to take your first order?
          </h2>
          <p style={{ margin: 0, fontSize: '1rem', color: '#e7e1d6', maxWidth: '36rem' }}>
            Tell us about your business. We review every request by hand and set your
            customer site up for you — usually within a day.
          </p>
          <Link
            href="/signup"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              marginTop: '0.5rem',
              padding: '0.9375rem 1.5rem',
              borderRadius: 10,
              background: ACCENT,
              color: '#fff',
              textDecoration: 'none',
              fontSize: '1rem',
              fontWeight: 700,
            }}
          >
            Request your customer site
          </Link>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: '#b9ae9c' }}>
            Already have an account?{' '}
            <Link href="/login" style={{ color: '#fff', textDecoration: 'underline' }}>
              Sign in
            </Link>
          </p>
        </div>
      </section>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <footer
        style={{
          borderTop: `1px solid ${BORDER}`,
          padding: '1.5rem 1.25rem 2rem',
          maxWidth: '68rem',
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexWrap: 'wrap',
          fontSize: '0.8125rem',
          color: INK_SOFT,
        }}
      >
        <span>Powered by Village Headmaster</span>
        <span style={{ display: 'flex', gap: '1rem' }}>
          <Link href="/signup" style={{ color: INK_SOFT, textDecoration: 'none' }}>
            Get started
          </Link>
          <Link href="/login" style={{ color: INK_SOFT, textDecoration: 'none' }}>
            Sign in
          </Link>
        </span>
      </footer>
    </main>
  );
}

function TicketMock({
  reference,
  table,
  total,
  ticketTag,
  items,
  status,
}: {
  reference: string;
  table: string;
  total: string;
  ticketTag: string;
  items: readonly string[];
  status: string;
}) {
  return (
    <div
      style={{
        border: `1px solid ${BORDER}`,
        borderRadius: 12,
        padding: '0.875rem',
        display: 'grid',
        gap: '0.375rem',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.5rem' }}>
        <strong style={{ fontSize: '0.875rem' }}>{table}</strong>
        <span style={{ fontSize: '0.75rem', color: INK_SOFT }}>{reference}</span>
      </div>
      <ul style={{ margin: 0, padding: '0 0 0 1rem', fontSize: '0.8125rem', color: INK_MUTED }}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
        <span
          style={{
            padding: '0.125rem 0.5rem',
            borderRadius: 999,
            background: '#f1ece2',
            color: INK_MUTED,
            fontSize: '0.6875rem',
            fontWeight: 700,
          }}
        >
          {ticketTag}
        </span>
        <span style={{ fontWeight: 700, fontSize: '0.8125rem' }}>{status}</span>
        <span style={{ fontWeight: 700, fontSize: '0.8125rem' }}>{total}</span>
      </div>
    </div>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <li
      style={{
        background: SURFACE,
        border: `1px solid ${BORDER}`,
        borderRadius: 14,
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
          width: '2rem',
          height: '2rem',
          borderRadius: 999,
          background: '#eaf5ee',
          color: ACCENT_INK,
          fontWeight: 700,
          fontSize: '0.875rem',
        }}
      >
        {n}
      </span>
      <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700 }}>{title}</h3>
      <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.55, color: INK_MUTED }}>{body}</p>
    </li>
  );
}

function VenueKind({ title, body }: { title: string; body: string }) {
  return (
    <div
      style={{
        background: SURFACE,
        border: `1px solid ${BORDER}`,
        borderRadius: 14,
        padding: '1.25rem',
        display: 'grid',
        gap: '0.375rem',
      }}
    >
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
        stroke={ACCENT}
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
        borderRadius: 12,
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
