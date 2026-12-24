/**
 * Shared visual tokens for the platform console (/admin).
 *
 * The admin console used to be unstyled system text on white — functional, but it
 * read as an unfinished internal tool. It now uses the Village Headmaster brand from
 * the landing page, toned down for a working dashboard:
 *
 *   - Navy header band with the official crest, so it is recognisably the same
 *     product as order.vhm.ng.
 *   - Warm cream page background with white cards (bordered, lightly shadowed).
 *   - Serif display headings, PLUS Jakarta Sans body (the console font from the
 *     root layout).
 *   - Status colours that always pair a label with a colour: emerald = active,
 *     gold = pending, red = suspended.
 *
 * The layout is CARD-BASED rather than table-based: on a phone a four-column table
 * collapses into unreadable slivers, while a stack of cards stays usable. Desktop
 * gets the same cards in a roomier grid.
 */

export const ADMIN_UI = {
  navy: '#0e1925',
  navySoft: '#16283a',
  cream: '#f8f3eb',
  surface: '#ffffff',
  surfaceTint: '#fffdf9',
  border: '#e9e0d2',
  ink: '#1e160c',
  inkMuted: '#5c503d',
  inkSoft: '#8a7a62',
  emerald: '#2f9e6a',
  emeraldDeep: '#1f6f4a',
  emeraldTint: '#eaf5ee',
  gold: '#c9a227',
  goldTyped: '#7a5c07',
  goldTint: '#fdf3d7',
  danger: '#b42318',
  dangerTint: '#fef3f2',
  dangerBorder: '#fda29b',
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'var(--font-console), system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
} as const;

/** A rounded white card with the shared border and soft shadow. */
export const adminCard: React.CSSProperties = {
  background: ADMIN_UI.surface,
  border: `1px solid ${ADMIN_UI.border}`,
  borderRadius: 16,
  padding: '1.25rem',
  boxShadow: '0 4px 16px rgba(14, 25, 37, 0.06)',
};

/** Serif section heading. */
export const adminHeading: React.CSSProperties = {
  margin: 0,
  fontFamily: ADMIN_UI.serif,
  fontSize: '1.25rem',
  lineHeight: 1.15,
  letterSpacing: '-0.01em',
  color: ADMIN_UI.ink,
};

/** Small uppercase eyebrow label above a heading. */
export const adminEyebrow: React.CSSProperties = {
  margin: 0,
  fontSize: '0.6875rem',
  fontWeight: 700,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  color: ADMIN_UI.emeraldDeep,
};

export const adminInput: React.CSSProperties = {
  padding: '0.4375rem 0.5625rem',
  border: '1px solid #d8cdbc',
  borderRadius: 8,
  fontSize: '0.8125rem',
  fontFamily: ADMIN_UI.sans,
  color: ADMIN_UI.ink,
  background: ADMIN_UI.surfaceTint,
  width: '100%',
  boxSizing: 'border-box',
};

interface StatusTone {
  readonly label: string;
  readonly bg: string;
  readonly fg: string;
  readonly dot: string;
}

/** A status pill: colour plus a readable label, never colour alone. */
export function statusTone(status: 'pending' | 'active' | 'suspended'): StatusTone {
  if (status === 'active') {
    return {
      label: 'Active',
      bg: ADMIN_UI.emeraldTint,
      fg: ADMIN_UI.emeraldDeep,
      dot: ADMIN_UI.emerald,
    };
  }
  if (status === 'suspended') {
    return {
      label: 'Suspended',
      bg: ADMIN_UI.dangerTint,
      fg: ADMIN_UI.danger,
      dot: ADMIN_UI.danger,
    };
  }
  return {
    label: 'Pending',
    bg: ADMIN_UI.goldTint,
    fg: ADMIN_UI.goldTyped,
    dot: ADMIN_UI.gold,
  };
}

/** A small pill badge with a leading dot. */
export function badgeStyle(status: 'pending' | 'active' | 'suspended'): React.CSSProperties {
  const tone = statusTone(status);
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.375rem',
    padding: '0.1875rem 0.5625rem',
    borderRadius: 999,
    background: tone.bg,
    color: tone.fg,
    fontSize: '0.6875rem',
    fontWeight: 700,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    whiteSpace: 'nowrap',
  };
}
