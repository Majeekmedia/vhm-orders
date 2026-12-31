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
    <div className="vha-mfa">
      <p>Enter the 6-digit code from your authenticator app.</p>

      <label htmlFor="code" className="vha-field">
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
        className="vha-input vha-code-input"
      />

      <button
        onClick={submit}
        disabled={busy || code.length !== 6}
        className="vha-btn vha-btn-primary"
        style={{ justifySelf: 'start' }}
      >
        {busy ? 'Verifying…' : 'Continue'}
      </button>

      {error !== null && (
        <p role="alert" className="vha-error-box">
          {error}
        </p>
      )}
    </div>
  );
}
