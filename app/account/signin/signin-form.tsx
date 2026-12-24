'use client';

/** Customer sign-in form. Mirrors the staff form's structure, with its own action. */

import { useActionState } from 'react';
import { authButtonStyle, authInputStyle, authLabelStyle, AUTH_BRAND } from '@/app/auth-shell';
import { PasswordInput } from '@/app/password-input';
import { customerSignInAction, type CustomerSigninState } from './actions';

const initialState: CustomerSigninState = { error: null };

export function CustomerSigninForm() {
  const [state, formAction, pending] = useActionState(customerSignInAction, initialState);

  return (
    <form action={formAction} style={{ display: 'grid', gap: '1rem' }}>
      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="email" style={authLabelStyle}>
          Email
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required style={authInputStyle} />
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="password" style={authLabelStyle}>
          Password
        </label>
        <PasswordInput id="password" name="password" autoComplete="current-password" required />
      </div>

      {state.error !== null && (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '0.625rem 0.75rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            color: '#991b1b',
            fontSize: '0.875rem',
          }}
        >
          {state.error}
        </p>
      )}

      <button
        type="submit"
        className="au-btn"
        disabled={pending}
        style={{
          ...authButtonStyle,
          background: pending ? '#94a3b8' : AUTH_BRAND.emerald,
          cursor: pending ? 'not-allowed' : 'pointer',
        }}
      >
        {pending ? 'Signing in...' : 'Sign in'}
      </button>
    </form>
  );
}
