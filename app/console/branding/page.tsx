/**
 * Branding editor page (FR-007, FR-008).
 *
 * Guard order is the console standard: session â†’ membership â†’ permission. A user
 * without `business.branding.publish` gets a 404, not a form that rejects on submit â€”
 * showing the form would confirm the page exists and waste their time.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { BrandingEditor } from './branding-editor';
import { loadBranding } from './actions';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Branding â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function BrandingPage() {
  const context = await getConsoleContext();
  if (!context) notFound();

  if (!allows(context.actor, 'business.branding.publish')) notFound();

  const { business, actor } = context;
  const { draft, published, themeVersion } = await loadBranding(business.id);

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem' }}>
        <ConsoleBackLink actor={actor} current="/console/branding" />
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Branding</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          How {business.name} looks to customers. Changes are saved as a draft and stay
          invisible to customers until you publish.
        </p>
      </header>

      <BrandingEditor
        businessName={business.name}
        businessSlug={business.slug}
        initialDraft={draft}
        published={published}
        themeVersion={themeVersion}
      />

      <RelatedLinks current="/console/branding" />
    </main>
  );
}
