'use client';

/**
 * Accept-invite form.
 *
 * ## Why this calls one server action instead of `supabase.auth.signUp`
 *
 * The first version signed up in the browser. Against the real project that failed
 * with **"email rate limit exceeded"** — `signUp` sends a confirmation email through
 * Supabase's built-in SMTP, which allows only a handful per hour. An invitation system
 * that breaks on the third invitee of the day is not an invitation system.
 *
 * It was also asking the invitee to prove ownership of an address twice: they already
 * received a single-use token at that address, which is stronger proof than a click.
 *
 * So the account is created server-side with `email_confirm: true` and the password
 * chosen here. No email is sent, no rate limit applies.
 *
 * The form's job is therefore just: validate the two passwords locally, POST them, and
 * route onward on success.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { registerAndAcceptAction } from './actions';
import { authButtonStyle, authInputStyle, authLabelStyle, AUTH_BRAND } from '../auth-shell';

const MIN_PASSWORD_LENGTH = 12;

export function AcceptForm({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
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
    const result = await registerAndAcceptAction(token, password);
    setBusy(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    /*
     * The account exists and the membership is created, but this browser has no session
     * yet — the account was created server-side. Sign in with the password just chosen
     * so the console is reachable immediately.
     */
    const { createBrowserClient } = await import('@supabase/ssr');
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    // A failed sign-in still means they joined; send them to the login page rather than
    // pretending the whole thing failed.
    if (signInError) {
      router.push('/login?joined=1');
      return;
    }

    router.push('/console');
    router.refresh();
  }

  return (
    <form onSubmit={submit} style={{ display: 'grid', gap: '1rem' }}>
      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="invite-password" style={authLabelStyle}>
          Choose a password
        </label>
        <input
          id="invite-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-describedby="invite-password-hint"
          style={inputStyle}
        />
        <p id="invite-password-hint" style={{ margin: 0, fontSize: '0.75rem', color: AUTH_BRAND.inkSoft }}>
          At least {MIN_PASSWORD_LENGTH} characters.
        </p>
      </div>

      <div style={{ display: 'grid', gap: '0.375rem' }}>
        <label htmlFor="invite-confirm" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
          Confirm password
        </label>
        <input
          id="invite-confirm"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          style={inputStyle}
        />
      </div>

      {error !== null && (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '0.625rem 0.75rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 6,
            color: '#991b1b',
            fontSize: '0.8125rem',
          }}
        >
          {error}
        </p>
      )}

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
        {busy ? 'Joining…' : 'Join and sign in'}
      </button>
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
