/**
 * Button - the one place a button's look is decided.
 *
 * Before this existed every screen carried its own `primaryButtonStyle` and
 * `secondaryButtonStyle` inline object, which is why no two screens had quite the same
 * padding or radius. The styles now live here, expressed as CSS custom properties from
 * globals.css.
 *
 * WHY A CLASS-BASED STYLE OBJECT AND NOT A CSS MODULE
 *
 * The console's screens are server components that interpolate inline styles. Keeping
 * the primitives as ordinary React components means a screen needs no CSS import and no
 * build wiring, and the `style` prop still works for the odd one-off (a grid template).
 *
 * ACCESSIBILITY
 *
 * Every button carries `.focus-ring` so keyboard focus is visible (NFR-006). A disabled
 * button keeps its label and is marked `aria-busy` while an action is in flight, so a
 * slow network reads as "working" rather than "broken".
 */

import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'sm' | 'md';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'style'> {
  readonly variant?: Variant;
  readonly size?: Size;
  readonly pending?: boolean;
  readonly children: ReactNode;
  readonly style?: React.CSSProperties;
}

const BASE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--space-2)',
  fontFamily: 'inherit',
  fontWeight: 'var(--weight-semibold)',
  lineHeight: 1.2,
  borderRadius: 'var(--radius-md)',
  border: '1px solid transparent',
  cursor: 'pointer',
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  transition: 'background 150ms ease, border-color 150ms ease, color 150ms ease',
};

const SIZES: Record<Size, React.CSSProperties> = {
  sm: { padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-sm)' },
  md: { padding: 'var(--space-2) var(--space-4)', fontSize: 'var(--text-base)' },
};

const VARIANTS: Record<Variant, React.CSSProperties> = {
  primary: {
    background: 'var(--color-primary)',
    color: 'var(--color-on-primary)',
  },
  secondary: {
    background: 'var(--color-surface)',
    color: 'var(--color-text)',
    borderColor: 'var(--color-border-strong)',
  },
  danger: {
    background: 'var(--color-danger)',
    color: '#ffffff',
  },
  ghost: {
    background: 'transparent',
    color: 'var(--color-accent)',
  },
};

export function Button({
  variant = 'primary',
  size = 'md',
  pending = false,
  disabled,
  children,
  style,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled === true || pending;

  return (
    <button
      type="button"
      {...rest}
      disabled={isDisabled}
      aria-busy={pending ? true : undefined}
      className="focus-ring"
      style={{
        ...BASE,
        ...SIZES[size],
        ...VARIANTS[variant],
        ...(isDisabled
          ? {
              opacity: 0.5,
              cursor: 'not-allowed',
              // A pending button is not "off", it is working. Same colour, just muted.
            }
          : {}),
        ...style,
      }}
    >
      {pending ? 'Working...' : children}
    </button>
  );
}
