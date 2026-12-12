'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';

/**
 * MFA enrolment.
 *
 * Supabase's enrolment is two calls: `enrol` returns a QR code and a secret, then
 * `challenge` + `verify` proves the user scanned it. The factor is **unverified**
 * until the first successful code, so an interrupted enrolment leaves the account no
 * less protected than before — an important property, because a half-enrolled admin
 * must not be treated as "has MFA".
 */
export function EnrolForm() {
  const router = useRouter();
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function client() {
    return createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }

  async function startEnrolment() {
    setBusy(true);
    setError(null);
    const supabase = client();

    const { data, error: enrolError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Platform console',
    });

    if (enrolError || !data) {
      setError('Could not start enrolment. Try again.');
      setBusy(false);
      return;
    }

    setFactorId(data.id);
    setQr(data.totp.qr_code);
    setSecret(data.totp.secret);
    setBusy(false);
  }

  async function confirm() {
    if (factorId === null) return;
    setBusy(true);
    setError(null);

    const supabase = client();
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId,
    });

    if (challengeError || !challenge) {
      setError('Could not start verification. Try again.');
      setBusy(false);
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code: code.trim(),
    });

    if (verifyError) {
      // Deliberately vague: a wrong code and an expired challenge are both "try
      // again", and distinguishing them helps nobody but an attacker enumerating.
      setError('That code did not work. Check your authenticator and try again.');
      setBusy(false);
      return;
    }

    router.push('/admin');
    router.refresh();
  }

  if (qr === null) {
    return (
      <div style={{ display: 'grid', gap: '1rem' }}>
        <p style={{ margin: 0, fontSize: '0.875rem', color: '#475569' }}>
          Set up an authenticator app (Google Authenticator, 1Password, Authy) before
          continuing. You will need it every time you sign in.
        </p>
        <button
          onClick={startEnrolment}
          disabled={busy}
          style={{
            padding: '0.75rem 1rem',
            background: busy ? '#94a3b8' : '#0f172a',
            color: '#fff',
            border: 'none',
            borderRadius: 6,
            fontSize: '1rem',
            fontWeight: 600,
            cursor: busy ? 'not-allowed' : 'pointer',
          }}
        >
          {busy ? 'Starting…' : 'Set up authenticator'}
        </button>
        {error !== null && <ErrorBox message={error} />}
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <p style={{ margin: 0, fontSize: '0.875rem' }}>
        Scan this with your authenticator app, then enter the 6-digit code.
      </p>

      {/* The QR is an SVG data URI from Supabase; it encodes a TOTP secret. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="Authenticator QR code" width={180} height={180} />

      {secret !== null && (
        <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', wordBreak: 'break-all' }}>
          Cannot scan? Enter this key manually: <code>{secret}</code>
        </p>
      )}

      <label htmlFor="code" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        6-digit code
      </label>
      <input
        id="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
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
        onClick={confirm}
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
        {busy ? 'Verifying…' : 'Verify and continue'}
      </button>

      {error !== null && <ErrorBox message={error} />}
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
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
      {message}
    </p>
  );
}
