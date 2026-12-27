'use client';

/**
 * Two-factor controls for the signed-in owner or staff member.
 *
 * Supabase's enrolment is two calls: `enroll` returns a QR and a secret, then
 * `challenge` + `verify` proves the authenticator has it. The factor stays
 * **unverified** until the first correct code, so an interrupted enrolment leaves the
 * account exactly as protected as before — and the server gate (`console-context.ts`)
 * only ever treats a `verified` factor as "two-factor is on".
 *
 * Removing the factor is offered because a lost phone must not lock someone out
 * forever. It is a deliberate, separate button, not a side effect of anything else.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';

export interface FactorSummary {
  readonly id: string;
  readonly friendlyName: string;
  readonly createdAt: string;
}

export function SecurityPanel({
  factors,
  mfaRequiredNow,
}: {
  factors: readonly FactorSummary[];
  /** True when a factor exists but this session has not completed it yet. */
  mfaRequiredNow: boolean;
}) {
  const router = useRouter();
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [pendingFactorId, setPendingFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /*
   * The session cookie is what the server reads, so this must be the cookie-aware
   * @supabase/ssr client - NOT lib/supabase-browser's localStorage client, which would
   * not see the signed-in session at all. Same pattern as app/admin/mfa.
   */
  function client() {
    return createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }

  async function startEnrolment() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const supabase = client();
    if (!supabase) {
      setError('Two-factor is not available right now. Try again later.');
      setBusy(false);
      return;
    }

    const { data, error: enrolError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Village Headmaster Orders',
    });

    if (enrolError || !data) {
      setError('Could not start setup. Try again.');
      setBusy(false);
      return;
    }

    setPendingFactorId(data.id);
    setQr(data.totp.qr_code);
    setSecret(data.totp.secret);
    setBusy(false);
  }

  async function confirm() {
    if (pendingFactorId === null) return;
    setBusy(true);
    setError(null);

    const supabase = client();
    if (!supabase) {
      setError('Two-factor is not available right now. Try again later.');
      setBusy(false);
      return;
    }

    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId: pendingFactorId,
    });

    if (challengeError || !challenge) {
      setError('Could not start verification. Try again.');
      setBusy(false);
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: pendingFactorId,
      challengeId: challenge.id,
      code: code.trim(),
    });

    if (verifyError) {
      // Deliberately vague: a wrong code and an expired challenge are both "try again".
      setError('That code did not work. Check your authenticator and try again.');
      setCode('');
      setBusy(false);
      return;
    }

    setQr(null);
    setSecret(null);
    setPendingFactorId(null);
    setCode('');
    setBusy(false);
    setNotice('Two-factor is on. You will be asked for a code every time you sign in.');
    router.refresh();
  }

  async function remove(factorId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const supabase = client();
    if (!supabase) {
      setError('Two-factor is not available right now. Try again later.');
      setBusy(false);
      return;
    }

    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
    if (unenrollError) {
      setError('Could not turn off two-factor. Try again.');
      setBusy(false);
      return;
    }

    setBusy(false);
    setNotice('Two-factor is off. Your password alone signs you in again.');
    router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      {mfaRequiredNow && (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '0.625rem 0.75rem',
            background: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning-border)',
            borderRadius: 6,
            color: 'var(--color-warning)',
            fontSize: '0.8125rem',
          }}
        >
          Two-factor is on for this account, but you have not verified it in this
          session yet.{' '}
          <a href="/console/mfa/challenge" style={{ fontWeight: 700, color: 'inherit' }}>
            Enter your code
          </a>
          .
        </p>
      )}

      {factors.length > 0 && (
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          {factors.map((factor) => (
            <div
              key={factor.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
                padding: '0.625rem 0.75rem',
                border: '1px solid var(--color-border)',
                borderRadius: 8,
                background: '#fff',
              }}
            >
              <span style={{ fontSize: '0.875rem' }}>
                <strong>{factor.friendlyName}</strong>{' '}
                <span style={{ color: 'var(--color-text-subtle)', fontSize: '0.8125rem' }}>
                  added {factor.createdAt}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void remove(factor.id)}
                disabled={busy}
                style={{
                  padding: '0.3rem 0.625rem',
                  background: '#fff',
                  border: '1px solid var(--color-danger-border)',
                  borderRadius: 6,
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: 'var(--color-danger)',
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                Turn off
              </button>
            </div>
          ))}
        </div>
      )}

      {qr === null && (
        <button
          type="button"
          onClick={() => void startEnrolment()}
          disabled={busy}
          style={{
            padding: '0.5rem 0.875rem',
            background: 'var(--color-accent)',
            color: '#fff',
            border: 'none',
            borderRadius: 6,
            fontSize: '0.875rem',
            fontWeight: 600,
            cursor: busy ? 'not-allowed' : 'pointer',
            justifySelf: 'start',
          }}
        >
          {busy ? 'Starting…' : factors.length > 0 ? 'Set up another authenticator' : 'Turn on two-factor'}
        </button>
      )}

      {qr !== null && (
        <div style={{ display: 'grid', gap: '0.75rem', maxWidth: '22rem' }}>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            Scan this with an authenticator app (Google Authenticator, 1Password, Authy),
            then enter the 6-digit code it shows.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Authenticator QR code" width={180} height={180} />
          {secret !== null && (
            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)', wordBreak: 'break-all' }}>
              Cannot scan? Enter this key manually: <code>{secret}</code>
            </p>
          )}
          <label htmlFor="mfa-code" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
            6-digit code
          </label>
          <input
            id="mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            style={{
              padding: '0.5rem 0.625rem',
              border: '1px solid var(--color-border-strong)',
              borderRadius: 6,
              fontSize: '1.125rem',
              letterSpacing: '0.25em',
              maxWidth: '10rem',
              fontFamily: 'inherit',
            }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void confirm()}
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
              }}
            >
              {busy ? 'Verifying…' : 'Verify and turn on'}
            </button>
            <button
              type="button"
              onClick={() => {
                setQr(null);
                setSecret(null);
                setPendingFactorId(null);
                setCode('');
              }}
              disabled={busy}
              style={{
                padding: '0.5rem 0.875rem',
                background: '#fff',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 6,
                fontSize: '0.875rem',
                fontWeight: 600,
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {notice !== null && (
        <p role="status" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-success)' }}>
          {notice}
        </p>
      )}
      {error !== null && (
        <p role="alert" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
          {error}
        </p>
      )}
    </div>
  );
}
