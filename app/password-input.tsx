'use client';

/**
 * A password field with a show/hide toggle.
 *
 * A separate component so the toggle and its accessibility wiring are written once,
 * not copied into every form. Design notes:
 *
 *   - The toggle is a real `<button type="button">`, never inside a label, with an
 *     `aria-label` that changes with state ("Show password" / "Hide password") and
 *     `aria-pressed` so screen readers hear the current state.
 *   - It never steals focus from the field: on mousedown we preventDefault so the
 *     caret stays where the user left it.
 *   - The input keeps whatever props a caller passes (id, name, autoComplete,
 *     minLength, aria-describedby, aria-invalid) so validation wiring is unchanged.
 *   - Spelled-out icon is inline SVG (an eye), not an emoji - the repo rule is no
 *     emoji as icons.
 */

import { useState } from 'react';
import { authInputStyle, AUTH_BRAND } from './auth-shell';

type PasswordInputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  /** Text for the toggle, announced by screen readers. Defaults to "password". */
  readonly fieldName?: string;
};

export function PasswordInput({ fieldName = 'password', style, ...inputProps }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <input
        {...inputProps}
        type={visible ? 'text' : 'password'}
        style={{ ...authInputStyle, ...style, paddingRight: '3.25rem' }}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        onMouseDown={(event) => event.preventDefault()}
        aria-label={visible ? `Hide ${fieldName}` : `Show ${fieldName}`}
        aria-pressed={visible}
        style={{
          position: 'absolute',
          right: '0.375rem',
          top: '50%',
          transform: 'translateY(-50%)',
          display: 'grid',
          placeItems: 'center',
          width: '2.375rem',
          height: '2.375rem',
          padding: 0,
          border: 'none',
          borderRadius: 8,
          background: 'transparent',
          cursor: 'pointer',
          color: AUTH_BRAND.inkMuted,
        }}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M3 3l18 18" strokeLinecap="round" />
      <path d="M10.6 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.1 4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6.2 6.7A17.7 17.7 0 0 0 2 12s3.5 7 10 7a10.3 10.3 0 0 0 4.2-.9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
