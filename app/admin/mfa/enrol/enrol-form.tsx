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
      <div className="vha-mfa">
        <p>
          Set up an authenticator app (Google Authenticator, 1Password, Authy) before
          continuing. You will need it every time you sign in.
        </p>
        <button onClick={startEnrolment} disabled={busy} className="vha-btn vha-btn-primary">
          {busy ? 'Starting…' : 'Set up authenticator'}
        </button>
        {error !== null && <ErrorBox message={error} />}
      </div>
    );
  }

  return (
    <div className="vha-mfa">
      <p>Scan this with your authenticator app, then enter the 6-digit code.</p>

      {/* The QR is an SVG data URI from Supabase; it encodes a TOTP secret. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="Authenticator QR code" width={180} height={180} className="vha-qr" />

      {secret !== null && (
        <p style={{ fontSize: '0.75rem', wordBreak: 'break-all' }}>
          Cannot scan? Enter this key manually: <code>{secret}</code>
        </p>
      )}

      <label htmlFor="code" className="vha-field">
        6-digit code
      </label>
      <input
        id="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        className="vha-input vha-code-input"
      />

      <button
        onClick={confirm}
        disabled={busy || code.length !== 6}
        className="vha-btn vha-btn-primary"
        style={{ justifySelf: 'start' }}
      >
        {busy ? 'Verifying…' : 'Verify and continue'}
      </button>

      {error !== null && <ErrorBox message={error} />}
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <p role="alert" className="vha-error-box">
      {message}
    </p>
  );
}
