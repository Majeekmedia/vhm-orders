/**
 * Console two-factor challenge page (client decision 2026-12-27).
 *
 * Reached only when the signed-in member has a verified factor and this session is
 * still at `aal1`. Calls `getConsoleContext({ allowPendingMfa: true })` so the gate
 * does not redirect here in a loop.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { consoleMfaRequired, getConsoleFactorState } from '@/lib/mfa';
import { ConsoleChallengeForm } from './challenge-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Two-factor verification — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function ConsoleMfaChallengePage() {
  const context = await getConsoleContext({ allowPendingMfa: true });
  if (!context) notFound();

  const { assurance, factors } = await getConsoleFactorState();

  // Already satisfied, or no factor at all: nothing to challenge.
  if (!consoleMfaRequired(assurance)) redirect('/console');
  if (factors.length === 0) redirect('/console');

  return (
    <main style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: '30rem' }}>
      <header>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Two-factor verification</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          {context.business.name} protects your account with two-factor authentication.
        </p>
      </header>

      <section
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          padding: 'var(--space-4)',
          border: '1px solid var(--color-border)',
          borderRadius: 10,
          background: '#fff',
        }}
      >
        <ConsoleChallengeForm />
      </section>

      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
        Lost your authenticator? Ask the owner to reset it, or{' '}
        <Link href="/console/security" style={{ color: 'var(--color-accent)' }}>
          open Security
        </Link>{' '}
        from a device that is still signed in.
      </p>
    </main>
  );
}
