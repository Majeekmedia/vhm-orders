'use client';

import { useActionState } from 'react';
import { signInAction, type SignInState } from './actions';

const initialState: SignInState = { error: null };

export function SignInForm() {
  const [state, formAction, pending] = useActionState(signInAction, initialState);

  return (
    <form action={formAction} style={{ display: 'grid', gap: '1rem' }}>
      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="email" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          style={{
            padding: '0.625rem 0.75rem',
            border: '1px solid #cbd5e1',
            borderRadius: 6,
            fontSize: '1rem',
          }}
        />
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="password" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          style={{
            padding: '0.625rem 0.75rem',
            border: '1px solid #cbd5e1',
            borderRadius: 6,
            fontSize: '1rem',
          }}
        />
      </div>

      {state.error !== null && (
        // role="alert" so a screen reader announces the failure without the user
        // having to hunt for it.
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '0.625rem 0.75rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 6,
            color: '#991b1b',
            fontSize: '0.875rem',
          }}
        >
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        style={{
          padding: '0.75rem 1rem',
          background: pending ? '#94a3b8' : '#0f172a',
          color: '#ffffff',
          border: 'none',
          borderRadius: 6,
          fontSize: '1rem',
          fontWeight: 600,
          cursor: pending ? 'not-allowed' : 'pointer',
        }}
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
