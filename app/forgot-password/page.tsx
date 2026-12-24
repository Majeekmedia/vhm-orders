'use client';

/**
 * Forgot-password page.
 *
 * Deliberately says the same thing whatever happens: the email field could otherwise
 * be used to test which addresses have accounts.
 */

import { useActionState } from 'react';
import Link from 'next/link';
import {
  AuthShell,
  authButtonStyle,
  authInputStyle,
  authLabelStyle,
  AUTH_BRAND,
} from '../auth-shell';
import { requestPasswordResetAction, type ForgotPasswordState } from './actions';

const initialState: ForgotPasswordState = { status: 'idle', message: null };

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(
    requestPasswordResetAction,
    initialState,
  );

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email address you signed up with, and we will send you a link to choose a new password."
      footer={
        <Link href="/login" style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}>
          Back to sign in
        </Link>
      }
    >
      <form action={formAction} style={{ display: 'grid', gap: '1rem' }}>
        <div style={{ display: 'grid', gap: '0.375rem' }}>
          <label htmlFor="forgot-email" style={authLabelStyle}>
            Email address
          </label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            style={authInputStyle}
          />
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
          {pending ? 'Sending...' : 'Send reset link'}
        </button>

        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: 0,
              fontSize: '0.8125rem',
              color: state.status === 'error' ? '#991b1b' : AUTH_BRAND.emeraldDeep,
            }}
          >
            {state.message}
          </p>
        )}
      </form>
    </AuthShell>
  );
}
