'use client';

/**
 * Customer sign-up form (2026-12-24).
 *
 * Fields: name, phone, email, password. Name + phone are required (owner decision) -
 * the account exists to keep those details. On success the account is usable at once
 * and unverified; the page shows a confirmation and sends them to sign in.
 */

import { useActionState } from 'react';
import { authButtonStyle, authInputStyle, authLabelStyle, AUTH_BRAND } from '@/app/auth-shell';
import { PasswordInput } from '@/app/password-input';
import { customerSignUpAction } from './actions';
import { initialCustomerSignupState } from './state';

export function CustomerSignupForm({ statusToken }: { readonly statusToken?: string | null }) {
  const [state, formAction, pending] = useActionState(customerSignUpAction, initialCustomerSignupState);
  const errors = state.fieldErrors;

  if (state.status === 'created' || state.status === 'exists') {
    return (
      <div
        role="status"
        style={{
          display: 'grid',
          gap: '0.5rem',
          padding: '0.9375rem 1rem',
          background: state.status === 'created' ? '#f0fdf4' : '#fffbeb',
          border: `1px solid ${state.status === 'created' ? '#bbf7d0' : '#fde68a'}`,
          borderRadius: 12,
          color: state.status === 'created' ? AUTH_BRAND.emeraldDeep : '#7c5e10',
        }}
      >
        <p style={{ margin: 0, fontWeight: 700 }}>
          {state.status === 'created' ? 'Your account is ready' : 'Check your email'}
        </p>
        <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>{state.message}</p>
        <p style={{ margin: 0, fontSize: '0.875rem' }}>
          <a
            href="/account/signin"
            style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}
          >
            Sign in to your account
          </a>
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} style={{ display: 'grid', gap: '1rem' }} noValidate>
      {statusToken !== undefined && statusToken !== null && statusToken !== '' && (
        <input type="hidden" name="orderToken" value={statusToken} />
      )}
      {state.status === 'error' && state.message !== null && (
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
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="name" style={authLabelStyle}>
          Your name
        </label>
        <input
          id="name"
          name="name"
          autoComplete="name"
          required
          aria-invalid={Boolean(errors['name'])}
          style={authInputStyle}
        />
        {errors['name'] && (
          <p style={{ margin: 0, fontSize: '0.75rem', color: '#991b1b' }}>{errors['name']}</p>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="phone" style={authLabelStyle}>
          Phone
        </label>
        <input
          id="phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          aria-invalid={Boolean(errors['phone'])}
          style={authInputStyle}
        />
        {errors['phone'] && (
          <p style={{ margin: 0, fontSize: '0.75rem', color: '#991b1b' }}>{errors['phone']}</p>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="email" style={authLabelStyle}>
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          aria-invalid={Boolean(errors['email'])}
          style={authInputStyle}
        />
        {errors['email'] && (
          <p style={{ margin: 0, fontSize: '0.75rem', color: '#991b1b' }}>{errors['email']}</p>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="password" style={authLabelStyle}>
          Password
        </label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
        />
        <p style={{ margin: 0, fontSize: '0.75rem', color: AUTH_BRAND.inkSoft }}>At least 8 characters.</p>
      </div>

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
        {pending ? 'Creating your account...' : 'Create my account'}
      </button>
    </form>
  );
}
