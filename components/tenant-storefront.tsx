/**
 * Tenant storefront view (FR-007, FR-009).
 *
 * A component rather than a route: path-based tenants all resolve to `/`, so there
 * is exactly one route and it renders whichever surface the proxy resolved. Two
 * route groups both claiming `/` is a build error in the App Router, so the surface
 * branching lives here instead.
 *
 * Branding is applied as **CSS custom properties** from a typed set of values —
 * never raw CSS or HTML from the database, which would make every tenant's theme an
 * injection surface (design.md, "Rejected: custom CSS or a page builder").
 */

import type { TenantLookup } from '@/lib/tenant-lookup';

interface Theme {
  primaryColor: string;
  secondaryColor: string;
  tagline: string;
  logoUrl: string | null;
}

/** Naira formatting, locale-independent so server and client agree. */
export function formatNaira(kobo: number): string {
  const naira = Math.floor(kobo / 100);
  const rest = kobo % 100;
  const grouped = String(naira).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `₦${grouped}.${String(rest).padStart(2, '0')}`;
}

/**
 * Read theme values defensively.
 *
 * `branding` is JSON from the database and could contain anything — including
 * values written before this code existed. Every field is narrowed to a safe type
 * with a fallback, and colours are validated as hex so nothing can smuggle CSS.
 */
export function readTheme(branding: Record<string, unknown>): Theme {
  const hex = /^#[0-9a-fA-F]{6}$/;
  const asString = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

  const primary = asString(branding['primaryColor']);
  const secondary = asString(branding['secondaryColor']);
  const logo = asString(branding['logoUrl']);

  return {
    primaryColor: hex.test(primary) ? primary : '#0f172a',
    secondaryColor: hex.test(secondary) ? secondary : '#334155',
    tagline: asString(branding['tagline']).slice(0, 200),
    // Only https or a root-relative path: `javascript:` in an img src is a classic
    // injection that a naive template would happily render.
    logoUrl: /^https:\/\//.test(logo) || logo.startsWith('/') ? logo : null,
  };
}

export function TenantStorefront({ tenant }: { tenant: Extract<TenantLookup, { found: true }> }) {
  const theme = readTheme(tenant.branding);

  return (
    <main
      style={{
        minHeight: '100vh',
        margin: 0,
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        background: '#f8fafc',
        color: theme.primaryColor,
      }}
    >
      <header
        style={{
          background: theme.primaryColor,
          color: '#ffffff',
          padding: '1.5rem',
          display: 'flex',
          alignItems: 'center',
          gap: '1rem',
        }}
      >
        {theme.logoUrl !== null && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={theme.logoUrl}
            alt=""
            width={48}
            height={48}
            style={{ borderRadius: 8, objectFit: 'cover', background: '#fff' }}
          />
        )}
        <div>
          <h1 style={{ margin: 0, fontSize: '1.375rem' }}>{tenant.name}</h1>
          {theme.tagline !== '' && (
            <p style={{ margin: '0.25rem 0 0', opacity: 0.85, fontSize: '0.875rem' }}>
              {theme.tagline}
            </p>
          )}
        </div>
      </header>

      <section style={{ padding: '1.5rem', maxWidth: '40rem' }}>
        <p style={{ marginTop: 0 }}>
          Welcome. The menu and ordering arrive with the catalogue milestone.
        </p>

        <div
          style={{
            border: '1px solid #e2e8f0',
            borderRadius: 8,
            padding: '1rem',
            background: '#ffffff',
          }}
        >
          <p style={{ margin: 0, fontSize: '0.875rem', color: theme.secondaryColor }}>
            Example price formatting: <strong>{formatNaira(250_000)}</strong>
          </p>
        </div>
      </section>

      <footer
        style={{
          padding: '1.5rem',
          fontSize: '0.75rem',
          color: theme.secondaryColor,
          borderTop: '1px solid #e2e8f0',
        }}
      >
        {/*
          FR-009: the platform attribution is mandatory and no business setting
          removes it. Rendered server-side so it is present in the served HTML, not
          injected by client JavaScript.
        */}
        Powered by <strong>Village Headmaster</strong>
      </footer>
    </main>
  );
}
