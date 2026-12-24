/**
 * Account shell tokens (2026-12-24).
 *
 * The customer account area now uses the SAME design system as the owner/staff console
 * and the platform admin: the Village Headmaster navy header band with the crest, a
 * warm cream canvas, white cards from the shared `@/components/ui` kit, and the token
 * variables in `app/globals.css`. Before this it was a plain cream page with hand-rolled
 * borders - functional but visibly a different product.
 *
 * Nothing here is a new palette: every value below is either an existing CSS custom
 * property or one of the landing/auth brand values already in `app/auth-shell.tsx`.
 */

export const ACCOUNT_UI = {
  navy: '#0e1925',
  navySoft: '#16283a',
  cream: '#f8f3eb',
  surface: '#ffffff',
  border: '#e9e0d2',
  ink: '#1e160c',
  inkMuted: '#5c503d',
  inkSoft: '#8a7a62',
  emerald: '#2f9e6a',
  emeraldDeep: '#1f6f4a',
  gold: '#c9a227',
  goldSoft: '#e8cf7a',
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'var(--font-console), system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
} as const;

/** A pill-style header action (same geometry as the admin console's header link). */
export const ACCOUNT_HEADER_LINK: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.375rem',
  padding: '0.4375rem 0.8125rem',
  borderRadius: 999,
  border: '1px solid rgba(255,255,255,0.28)',
  background: 'none',
  color: '#ffffff',
  textDecoration: 'none',
  fontSize: '0.8125rem',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

/** Solid emerald primary action (header CTA or card action). */
export const ACCOUNT_PRIMARY_LINK: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.375rem',
  padding: '0.5625rem 1rem',
  background: ACCOUNT_UI.emerald,
  color: '#ffffff',
  borderRadius: 8,
  fontSize: '0.8125rem',
  fontWeight: 700,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};

/** Small uppercase eyebrow, matching the admin band's label. */
export const ACCOUNT_EYEBROW: React.CSSProperties = {
  margin: 0,
  fontSize: '0.6875rem',
  fontWeight: 700,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  color: ACCOUNT_UI.goldSoft,
};
