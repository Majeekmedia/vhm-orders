'use client';

/**
 * Shared presentation primitives for the menu editor and the item panel.
 *
 * ## Why these moved out of `menu-manager.tsx`
 *
 * The editor and the item panel are two different screens that must look identical:
 * the same price echo, the same badge, the same buttons. When the badge lived inside
 * the manager, a second component could only copy it - and a copied button style is
 * how two screens in the same console drift apart.
 *
 * Nothing here touches the database or the server actions. It is styling and nothing
 * else, so importing it into any console screen is safe.
 */

import type React from 'react';
import { formatNaira } from '@/lib/money';

/** A small status pill: "Hidden", "Sold out", "Low stock". */
export function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: 'warning' | 'danger' | 'neutral';
}) {
  const palette = {
    warning: { background: 'var(--color-warning-bg)', border: 'var(--color-warning-border)', color: 'var(--color-warning)' },
    danger: { background: 'var(--color-danger-bg)', border: 'var(--color-danger-border)', color: 'var(--color-danger)' },
    neutral: { background: 'var(--color-border)', border: 'var(--color-border)', color: '#334155' },
  }[tone];

  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0.0625rem 0.375rem',
        fontSize: '0.6875rem',
        fontWeight: 600,
        borderRadius: 4,
        border: `1px solid ${palette.border}`,
        background: palette.background,
        color: palette.color,
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

/** A destructive button: white on red, used for delete and archive confirmations. */
export function DangerButton({
  children,
  disabled,
  type = 'submit',
}: {
  children: React.ReactNode;
  disabled?: boolean;
  type?: 'submit' | 'button';
}) {
  return (
    <button
      type={type}
      disabled={disabled ?? false}
      style={{
        padding: '0.25rem 0.5rem',
        background: 'var(--color-danger-bg)',
        color: 'var(--color-danger)',
        border: '1px solid var(--color-danger-border)',
        borderRadius: 5,
        fontSize: '0.75rem',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  );
}

/** A plain submit button for the small inline row forms (Hide, Show, Make default). */
export function SmallButton({ children }: { children: React.ReactNode }) {
  return <button type="submit" style={smallButtonStyle}>{children}</button>;
}

export function IconButton({
  children,
  label,
  disabled,
}: {
  children: React.ReactNode;
  label: string;
  disabled: boolean;
}) {
  return (
    <button
      type="submit"
      aria-label={label}
      disabled={disabled}
      style={{
        ...smallButtonStyle,
        padding: '0.125rem 0.375rem',
        opacity: disabled ? 0.35 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  );
}

/**
 * The price echo shown under a naira input.
 *
 * Client-side mirror of the server's parser, for the hint only: the server still
 * parses and rejects anything it cannot convert exactly. A hint that disagreed with
 * the server would be worse than no hint, so this is deliberately the same regex.
 */
export function parsePreview(input: string): string | null {
  const cleaned = input.replace(/₦/g, '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  const kobo = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(kobo)) return null;
  return formatNaira(kobo);
}

export const labelStyle: React.CSSProperties = { fontSize: '0.8125rem', fontWeight: 600 };

export const errorStyle: React.CSSProperties = { margin: 0, fontSize: '0.75rem', color: '#dc2626' };

export const hintStyle: React.CSSProperties = {
  margin: 0,
  fontSize: '0.75rem',
  color: 'var(--color-text-subtle)',
};

export const primaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: 'var(--color-accent)',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
  alignSelf: 'flex-start',
};

export const secondaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: '#ffffff',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
};

export const smallButtonStyle: React.CSSProperties = {
  padding: '0.25rem 0.5rem',
  background: '#ffffff',
  color: '#334155',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 5,
  fontSize: '0.75rem',
  fontWeight: 600,
  cursor: 'pointer',
};

export function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.5rem 0.625rem',
    border: `1px solid ${invalid ? '#dc2626' : 'var(--color-border-strong)'}`,
    borderRadius: 6,
    fontSize: '0.875rem',
    width: '100%',
    fontFamily: 'inherit',
    background: '#ffffff',
  };
}

/** The red block used for a form-level failure above a group of fields. */
export function FormError({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <div
      role="alert"
      style={{
        padding: '0.625rem 0.75rem',
        background: 'var(--color-danger-bg)',
        border: '1px solid var(--color-danger-border)',
        borderRadius: 6,
        color: 'var(--color-danger)',
        fontSize: '0.8125rem',
      }}
    >
      {message}
    </div>
  );
}

/** The green/red result line under a form. */
export function FormResult({ status, message }: { status: string; message: string | null }) {
  if (message === null) return null;
  const isError = status === 'error';
  return (
    <p
      role="status"
      style={{
        margin: 0,
        fontSize: '0.8125rem',
        color: isError ? 'var(--color-danger)' : 'var(--color-success)',
      }}
    >
      {message}
    </p>
  );
}
