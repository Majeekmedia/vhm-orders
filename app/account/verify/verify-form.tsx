'use client';

/**
 * Consume the verification token once on load.
 *
 * The link is a GET in the email; clicking it lands here and this posts the token to
 * the server action, which does the real check (digest, single use, expiry) and marks
 * the account confirmed. A token must not be consumed on every render, so this runs
 * once per mount.
 */

import { useEffect, useRef, useState } from 'react';
import { authButtonStyle, AUTH_BRAND } from '@/app/auth-shell';
import { completeVerifyEmailAction } from './actions';

export function VerifyForm({ token }: { token: string }) {
  const [state, setState] = useState<'working' | 'done' | 'error'>('working');
  const [message, setMessage] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void completeVerifyEmailAction(token).then((result) => {
      setState(result.status === 'done' ? 'done' : 'error');
      setMessage(result.message);
    });
  }, [token]);

  if (state === 'working') {
    return (
      <p role="status" style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
        Verifying your email...
      </p>
    );
  }

  if (state === 'done') {
    return (
      <div role="status" style={{ display: 'grid', gap: '0.75rem' }}>
        <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.emeraldDeep, fontWeight: 700 }}>
          {message ?? 'Your email is verified.'}
        </p>
        <a
          href="/account"
          className="au-btn"
          style={{ ...authButtonStyle, textAlign: 'center', textDecoration: 'none' }}
        >
          Go to your account
        </a>
      </div>
    );
  }

  return (
    <p role="alert" style={{ margin: 0, fontSize: '0.875rem', color: '#991b1b' }}>
      {message ?? 'This verification link could not be used.'}
    </p>
  );
}
