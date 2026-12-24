'use client';

/**
 * Forgot-password page.
 *
 * Deliberately says the same thing whatever happens: the email field could otherwise
 * be used to test which addresses have accounts.
 */

import { useActionState } from 'react';
import Link from 'next/link';
import { requestPasswordResetAction, type ForgotPasswordState } from './actions';

const initialState: ForgotPasswordState = { status: 'idle', message: null };

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(
    requestPasswordResetAction,
    initialState,
  );

  return (
    <main
      style={{
        minHeight: '100svh',
        display: 'grid',
        placeItems: 'center',
        background: '#f8fafc',
        padding: '1.5rem',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '26rem',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '2rem',
        }}
      >
        <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem', color: '#0f172a' }}>
          Reset your password
        </h1>
        <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#64748b' }}>
          Enter the email address you signed up with, and we will send you a link to
          choose a new password.
        </p>

        <form action={formAction} style={{ display: 'grid', gap: '1rem' }}>
          <div style={{ display: 'grid', gap: '0.375rem' }}>
            <label htmlFor="forgot-email" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
              Email address
            </label>
            <input
              id="forgot-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              style={{
                padding: '0.625rem 0.75rem',
                border: '1px solid #cbd5e1',
                borderRadius: 6,
                fontSize: '0.9375rem',
                width: '100%',
                fontFamily: 'inherit',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={pending}
            style={{
              padding: '0.625rem 1rem',
              background: pending ? '#94a3b8' : '#0f172a',
              color: '#ffffff',
              border: 'none',
              borderRadius: 6,
              fontSize: '0.9375rem',
              fontWeight: 600,
              cursor: pending ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {pending ? 'Sending...' : 'Send reset link'}
          </button>

          {state.message !== null && (
            <p
              role="status"
              style={{
                margin: 0,
                fontSize: '0.8125rem',
                color: state.status === 'error' ? '#991b1b' : '#166534',
              }}
            >
              {state.message}
            </p>
          )}
        </form>

        <p style={{ margin: '1.5rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
          <Link href="/login" style={{ color: '#64748b' }}>
            Back to sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
