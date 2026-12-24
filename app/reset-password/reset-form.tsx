'use client';

/**
 * The new-password form.
 *
 * Client-side checks give quick feedback; the server action re-checks everything,
 * because the browser is not trusted. `autoComplete="new-password"` is deliberate so
 * a password manager offers to generate rather than to fill the old one.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MIN_PASSWORD_LENGTH } from '@/lib/password-reset';
import {
  authButtonStyle,
  authInputStyle,
  authLabelStyle,
  AUTH_BRAND,
} from '../auth-shell';
import { completePasswordResetAction } from './actions';

export function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }

    setBusy(true);
    const result = await completePasswordResetAction(token, password, confirm);
    setBusy(false);

    if (result.status !== 'done') {
      setError(result.message ?? 'Could not reset the password.');
      return;
    }

    setDone(true);
    // Give the confirmation a beat, then send them to sign in.
    window.setTimeout(() => router.push('/login'), 1800);
  }

  if (done) {
    return (
      <p role="status" style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.emeraldDeep }}>
        Your password has been changed. Taking you to sign in...
      </p>
    );
  }

  return (
    <form onSubmit={submit} style={{ display: 'grid', gap: '1rem' }}>
      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="reset-password" style={authLabelStyle}>
          New password
        </label>
        <input
          id="reset-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          style={authInputStyle}
        />
        <p style={{ margin: 0, fontSize: '0.75rem', color: AUTH_BRAND.inkSoft }}>
          At least {MIN_PASSWORD_LENGTH} characters.
        </p>
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="reset-confirm" style={authLabelStyle}>
          Confirm new password
        </label>
        <input
          id="reset-confirm"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          style={authInputStyle}
        />
      </div>

      <button
        type="submit"
        className="au-btn"
        disabled={busy}
        style={{
          ...authButtonStyle,
          background: busy ? '#94a3b8' : AUTH_BRAND.emerald,
          cursor: busy ? 'not-allowed' : 'pointer',
        }}
      >
        {busy ? 'Saving...' : 'Change password'}
      </button>

      {error !== null && (
        <p role="alert" style={{ margin: 0, fontSize: '0.8125rem', color: '#991b1b' }}>
          {error}
        </p>
      )}
    </form>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '0.6875rem 0.8125rem',
  border: '1px solid #d8cdbc',
  borderRadius: 8,
  fontSize: '1rem',
  width: '100%',
  fontFamily: 'inherit',
  background: '#fffdf9',
  color: AUTH_BRAND.ink,
};
