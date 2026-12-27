/**
 * Security page â€” two-factor for the signed-in owner or staff member (client decision
 * 2026-12-27).
 *
 * Open to every member of the business (`allowPendingMfa: true`): it is their own
 * sign-in, nothing to do with their role. Customer accounts never reach `/console`.
 *
 * Off by default: nothing here is required until the person turns it on. Once on, the
 * gate in `getConsoleContext` requires the second factor on every new session.
 */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { consoleMfaRequired, getConsoleFactorState } from '@/lib/mfa';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { SecurityPanel, type FactorSummary } from './security-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Security â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default async function SecurityPage() {
  const context = await getConsoleContext({ allowPendingMfa: true });
  if (!context) notFound();

  const { actor, business } = context;
  const { assurance, factors } = await getConsoleFactorState();
  const mfaRequiredNow = consoleMfaRequired(assurance);

  const factorSummaries: FactorSummary[] = factors.map((factor) => ({
    id: factor.id,
    friendlyName: 'Authenticator app',
    createdAt: shortDate(factor.createdAt),
  }));

  return (
    <main style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: '42rem' }}>
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/security" />
      </nav>

      <header>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Security</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Two-factor authentication for your own sign-in at {business.name}.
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
        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.0625rem' }}>Two-factor authentication</h2>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            {factorSummaries.length === 0
              ? 'Off. Your password alone signs you in. Turn it on to also require a 6-digit code from an authenticator app on your phone.'
              : 'On. Every time you sign in you are asked for a 6-digit code from your authenticator app, in addition to your password.'}
          </p>
        </div>

        <SecurityPanel factors={factorSummaries} mfaRequiredNow={mfaRequiredNow} />

        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
          This protects your own account only. It does not change what staff or customers
          see. If you lose your phone, turn two-factor off from a device you are still
          signed in on, or ask Village Headmaster to reset it.
        </p>
      </section>

      <RelatedLinks current="/console/security" />
    </main>
  );
}
