/**
 * Printable QR sheet for a business's venues (FR-015, client decision 2026-12-24).
 *
 * One sticker per VENUE. The owner prints the same code as many times as they need and
 * places it wherever guests are - on tables in a bar or restaurant, on the wall of a
 * basketball court, at the reception desk of a hotel. Scanning it opens that venue's
 * menu; if the venue asks for a table the guest picks one before ordering.
 *
 * ## Why a full-page printable route rather than a CSS print rule on the venues screen
 *
 * The venues screen is a management surface with buttons, forms and warnings; printing it
 * would print all of that. This route renders **only** the sticker cards, so printing is
 * one clean page with one code per venue and nothing else.
 *
 * ## Why the QR is drawn as SVG, not an <img>
 *
 * A QR image needs a generator or a remote service to return a PNG. SVG is generated in
 * the same request from the same URL, so a sticker printed today encodes exactly the URL
 * the scanner path already serves, with no third-party round trip that could fail or
 * leak the tokens. The SVG is inline, so printing needs no network at all once the page
 * has loaded.
 *
 * ## Guard
 *
 * Same as the venues screen: `venue.manage`. A QR encodes a venue's ordering token, so
 * printing them all is not something a waiter or a stranger should be able to reach.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { getServiceClient } from '@/lib/supabase';
import { venueQrUrl } from '@/lib/venues';
import { qrSvg } from '@/lib/qr';
import { RelatedLinks } from '../../related-links';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Print QR codes - Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface VenueRow {
  id: string;
  name: string;
  slug: string | null;
  qr_token: string;
  ask_table_on_scan: boolean;
}

export default async function QrPrintPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'venue.manage')) notFound();

  const { business } = context;
  const supabase = getServiceClient();

  const { data: venues } = await supabase
    .from('venues')
    .select('id, name, slug, qr_token, ask_table_on_scan')
    .eq('business_id', business.id)
    .order('sort_order')
    .returns<VenueRow[]>();

  const rows = (venues ?? []).map((venue) => ({
    id: venue.id,
    name: venue.name,
    url: venueQrUrl(business.slug, venue.qr_token),
    asksTable: venue.ask_table_on_scan !== false,
  }));

  return (
    <main style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <style>{`
        .qr-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 1rem; }
        @media print {
          .qr-noprint { display: none !important; }
          body { background: #fff; }
          .qr-card { break-inside: avoid; }
        }
      `}</style>

      <div className="qr-noprint" style={{ marginBottom: '1.25rem' }}>
        <nav style={{ marginBottom: '0.75rem', fontSize: '0.875rem' }}>
          <Link href="/console/venues" style={{ color: 'var(--color-accent)' }}>
            ← Back to venues
          </Link>
        </nav>
        <h1 style={{ margin: 0, fontSize: '1.375rem' }}>Printable QR codes</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          {rows.length} {rows.length === 1 ? 'sticker' : 'stickers'} for {business.name} - one
          per venue. Print the same sticker as many times as you need and place it wherever
          guests are. A code only orders while its venue is open.
        </p>
        <div style={{ marginTop: '0.75rem' }}>
          <RelatedLinks current="/console/venues/print" />
        </div>
      </div>

      {rows.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          No venues yet. Add a venue first - every venue gets its own QR code.
        </p>
      ) : (
        <div className="qr-grid">
          {rows.map((row) => (
            <article
              key={row.id}
              id={`venue-${row.id}`}
              className="qr-card"
              style={{
                border: '1px solid var(--color-border)',
                borderRadius: 12,
                padding: '1rem',
                textAlign: 'center',
                background: '#fff',
                pageBreakInside: 'avoid',
              }}
            >
              <div
                style={{ width: '100%', maxWidth: '11rem', margin: '0 auto' }}
                // The SVG is generated from our own URL string and contains only <rect>
                // elements of the QR grid - no user text, no scripting.
                dangerouslySetInnerHTML={{ __html: qrSvg(row.url) }}
              />
              <p style={{ margin: '0.625rem 0 0', fontSize: '1rem', fontWeight: 700 }}>{row.name}</p>
              <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                Scan to see the menu and order
              </p>
              {row.asksTable && (
                <p style={{ margin: '0.125rem 0 0', fontSize: '0.6875rem', color: 'var(--color-text-subtle)' }}>
                  You will be asked which table you are at
                </p>
              )}
              <p
                style={{
                  margin: '0.375rem 0 0',
                  fontSize: '0.625rem',
                  color: 'var(--color-text-subtle)',
                  wordBreak: 'break-all',
                }}
              >
                {row.url}
              </p>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
