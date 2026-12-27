'use client';

/**
 * Console second-factor challenge.
 *
 * Same shape as the platform-admin challenge (`app/admin/mfa/challenge`): discover the
 * verified TOTP factor, start a challenge, verify the code. On success Supabase
 * upgrades this session to `aal2` and the console opens.
 *
 * The gate that sent the person here lives in `getConsoleContext`; this page is one of
 * the two that call it with `allowPendingMfa: true` so it stays reachable.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';

export function ConsoleChallengeForm() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  /* The session is cookie-based, so the cookie-aware ssr client is required here. */
  function client() {
    return createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }

  useEffect(() => {
    let cancelled = false;

    async function begin() {
      const supabase = client();
      if (!supabase) {
        if (!cancelled) {
          setError('Two-factor is not available right now. Try again later.');
          setBusy(false);
        }
        return;
      }

      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError || !factors) {
        if (!cancelled) {
          setError('Could not load your security settings. Try again.');
          setBusy(false);
        }
        return;
      }

      const totp = factors.totp.find((factor) => factor.status === 'verified');
      if (!totp) {
        // Nothing verified to challenge: the gate would not have sent them here.
        if (!cancelled) router.replace('/console/security');
        return;
      }

      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: totp.id,
      });
      if (cancelled) return;

      if (challengeError || !challenge) {
        setError('Could not start verification. Try again.');
        setBusy(false);
        return;
      }

      setFactorId(totp.id);
      setChallengeId(challenge.id);
      setBusy(false);
    }

    void begin();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function submit() {
    if (factorId === null || challengeId === null) return;
    setBusy(true);
    setError(null);

    const supabase = client();
    if (!supabase) {
      setError('Two-factor is not available right now. Try again later.');
      setBusy(false);
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId,
      code: code.trim(),
    });

    if (verifyError) {
      setError('That code did not work. Check your authenticator and try again.');
      setCode('');
      setBusy(false);
      // A challenge expires; start a fresh one so the next attempt is valid.
      const { data: fresh } = await supabase.auth.mfa.challenge({ factorId });
      if (fresh) setChallengeId(fresh.id);
      return;
    }

    router.push('/console');
    router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
        Enter the 6-digit code from your authenticator app.
      </p>

      <label htmlFor="console-mfa-code" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
        Code
      </label>
      <input
        id="console-mfa-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        disabled={busy}
        style={{
          padding: '0.5rem 0.625rem',
          border: '1px solid var(--color-border-strong)',
          borderRadius: 6,
          fontSize: '1.25rem',
          letterSpacing: '0.25em',
          maxWidth: '10rem',
          fontFamily: 'inherit',
        }}
      />

      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || code.length !== 6}
        style={{
          padding: '0.5rem 0.875rem',
          background: busy || code.length !== 6 ? '#94a3b8' : 'var(--color-accent)',
          color: '#fff',
          border: 'none',
          borderRadius: 6,
          fontSize: '0.875rem',
          fontWeight: 600,
          cursor: busy || code.length !== 6 ? 'not-allowed' : 'pointer',
          justifySelf: 'start',
        }}
      >
        {busy ? 'Verifying…' : 'Continue'}
      </button>

      {error !== null && (
        <p role="alert" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
          {error}
        </p>
      )}
    </div>
  );
}
