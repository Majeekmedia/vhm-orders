'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';

/**
 * MFA challenge.
 *
 * The user already proved a password; this proves the second factor. On success the
 * access token moves to `aal2` and the console renders.
 *
 * The factor id must be discovered first — a user may have several factors, and
 * challenging the wrong one fails in a way that looks like a wrong code. Only
 * `verified` factors are offered, because challenging an unverified one can never
 * succeed.
 */
export function ChallengeForm() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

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
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();

      if (listError || !factors) {
        if (!cancelled) {
          setError('Could not load your security settings. Try again.');
          setBusy(false);
        }
        return;
      }

      const totp = factors.totp.find((f) => f.status === 'verified');
      if (!totp) {
        // No verified factor: the caller should be on the enrolment page.
        if (!cancelled) router.replace('/admin/mfa/enrol');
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
    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId,
      code: code.trim(),
    });

    if (verifyError) {
      setError('That code did not work. Check your authenticator and try again.');
      setCode('');
      setBusy(false);
      // A challenge expires. Start a fresh one so the next attempt is valid.
      const { data: fresh } = await supabase.auth.mfa.challenge({ factorId });
      if (fresh) setChallengeId(fresh.id);
      return;
    }

    router.push('/admin');
    router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <p style={{ margin: 0, fontSize: '0.875rem', color: '#475569' }}>
        Enter the 6-digit code from your authenticator app.
      </p>

      <label htmlFor="code" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        Code
      </label>
      <input
        id="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        disabled={busy}
        style={{
          padding: '0.625rem 0.75rem',
          border: '1px solid #cbd5e1',
          borderRadius: 6,
          fontSize: '1.25rem',
          letterSpacing: '0.25em',
          maxWidth: '10rem',
        }}
      />

      <button
        onClick={submit}
        disabled={busy || code.length !== 6}
        style={{
          padding: '0.75rem 1rem',
          background: busy || code.length !== 6 ? '#94a3b8' : '#0f172a',
          color: '#fff',
          border: 'none',
          borderRadius: 6,
          fontSize: '1rem',
          fontWeight: 600,
          cursor: busy || code.length !== 6 ? 'not-allowed' : 'pointer',
        }}
      >
        {busy ? 'Verifying…' : 'Continue'}
      </button>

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
            fontSize: '0.875rem',
          }}
        >
          {error}
        </p>
      )}
    </div>
  );
}
