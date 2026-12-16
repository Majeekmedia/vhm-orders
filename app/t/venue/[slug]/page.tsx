/**
 * One venue's own page (FR-009a).
 *
 * URL shape: `/<business>/v/<venue-slug>` - rewritten by the proxy to `/t/venue/<slug>`
 * with the business slug in a header. The lookup is scoped by business in the same query,
 * so another business's venue slug does not resolve.
 *
 * ## Why `/v/` and not `/<business>/<venue-slug>`
 *
 * `/zema/t/<token>` already claims the first segment after the slug for the QR route, so a
 * venue called "t" would shadow it. The `/v/` prefix makes the two routes impossible to
 * confuse.
 *
 * ## What this page is
 *
 * The venue's shop window and its ordering door: hero photo (the venue's card image, with
 * the business's hero behind it), the venue's own menu with its per-venue availability
 * and prices, a table picker scoped to this venue, and the business's footer attribution.
 */

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';
import { loadVenuePage } from '@/lib/landing-page';
import { lookupTenant } from '@/lib/tenant-lookup';
import { NotTakingOrders } from '@/components/not-taking-orders';
import { VenueView } from '../venue-view';

export const dynamic = 'force-dynamic';

function readSlugFromParams(value: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : value;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: raw } = await params;
  const venueSlug = readSlugFromParams(raw);

  const headerStore = await headers();
  if (headerStore.get(SURFACE_HEADER) !== 'tenant') return { title: 'Not found' };
  const businessSlug = readTenantSlug(headerStore);
  if (businessSlug === null) return { title: 'Not found' };

  const page = await loadVenuePage(businessSlug, venueSlug);
  if (!page) return { title: 'Not found' };

  return {
    title: `${page.venue.name} - ${page.businessName}`,
    description:
      page.venue.description !== ''
        ? page.venue.description
        : `${page.venue.name} at ${page.businessName}.`,
  };
}

export default async function VenueRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: raw } = await params;
  const venueSlug = readSlugFromParams(raw);

  if (venueSlug === '') notFound();

  const headerStore = await headers();
  if (headerStore.get(SURFACE_HEADER) !== 'tenant') notFound();

  const businessSlug = readTenantSlug(headerStore);
  if (businessSlug === null) notFound();

  const page = await loadVenuePage(businessSlug, venueSlug);
  if (!page) {
    /*
     * `loadVenuePage` returns null both for a venue that does not exist and for a
     * business that is suspended or not open yet. Only the second deserves a message
     * (FR-003): telling a guest "we're closed" beats a 404 they read as a broken link.
     * The extra lookup runs only on this null path, not on every page view.
     */
    const tenant = await lookupTenant(businessSlug);
    if (!tenant.found && (tenant.reason === 'suspended' || tenant.reason === 'pending')) {
      return <NotTakingOrders businessName={tenant.name ?? null} reason={tenant.reason} />;
    }
    notFound();
  }

  return <VenueView page={page} />;
}
