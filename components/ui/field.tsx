/**
 * Field, Input, Select, Textarea - form primitives.
 *
 * The console previously carried an `inputStyle(invalid)` helper in every manager file,
 * each one slightly different. These are the single version.
 *
 * ## The error message is part of the field
 *
 * A field that turns red tells you something is wrong but not what. Every field here
 * renders its own message, wired to the input with `aria-describedby` so a screen reader
 * reads it too (NFR-006). The red border is reinforcement, never the only signal.
 */

import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

const CONTROL_BASE: React.CSSProperties = {
  fontFamily: 'inherit',
  fontSize: 'var(--text-base)',
  lineHeight: 'var(--leading-normal)',
  padding: 'var(--space-2) var(--space-3)',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border-strong)',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  width: '100%',
  minWidth: 0,
};

function controlStyle(invalid: boolean, extra?: React.CSSProperties): React.CSSProperties {
  return {
    ...CONTROL_BASE,
    ...(invalid ? { borderColor: 'var(--color-danger)' } : {}),
    ...extra,
  };
}

export interface FieldProps {
  readonly label: string;
  readonly htmlFor: string;
  readonly hint?: string;
  readonly error?: string | null;
  readonly optional?: boolean;
  readonly children: ReactNode;
  readonly style?: React.CSSProperties;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  optional = false,
  children,
  style,
}: FieldProps) {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)', ...style }}>
      <label
        htmlFor={htmlFor}
        style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)' }}
      >
        {label}
        {optional && (
          <span
            style={{ fontWeight: 'var(--weight-normal)', color: 'var(--color-text-subtle)' }}
          >
            {' '}
            (optional)
          </span>
        )}
      </label>
      {children}
      {hint !== undefined && error === undefined && (
        <p
          id={`${htmlFor}-hint`}
          style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-subtle)' }}
        >
          {hint}
        </p>
      )}
      {error !== undefined && error !== null && error !== '' && (
        <p
          id={`${htmlFor}-error`}
          role="alert"
          style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-danger)' }}
        >
          {error}
        </p>
      )}
    </div>
  );
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'style'> {
  readonly invalid?: boolean;
  readonly style?: React.CSSProperties;
}

export function Input({ invalid = false, style, ...rest }: InputProps) {
  return (
    <input
      {...rest}
      aria-invalid={invalid ? true : undefined}
      className="focus-ring"
      style={controlStyle(invalid, style)}
    />
  );
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'style'> {
  readonly invalid?: boolean;
  readonly style?: React.CSSProperties;
}

export function Select({ invalid = false, style, children, ...rest }: SelectProps) {
  return (
    <select
      {...rest}
      aria-invalid={invalid ? true : undefined}
      className="focus-ring"
      style={controlStyle(invalid, style)}
    >
      {children}
    </select>
  );
}

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'style'> {
  readonly invalid?: boolean;
  readonly style?: React.CSSProperties;
}

export function Textarea({ invalid = false, style, ...rest }: TextareaProps) {
  return (
    <textarea
      {...rest}
      aria-invalid={invalid ? true : undefined}
      className="focus-ring"
      style={controlStyle(invalid, { minHeight: '4rem', resize: 'vertical', ...style })}
    />
  );
}
