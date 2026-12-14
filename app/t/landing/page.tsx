/**
 * Business landing page route (FR-009a).
 *
 * URL shape: `/<slug>` - rewritten by the proxy to `/t/landing` with the tenant slug in a
 * header. The slug is verified against the database by the loader, so a slug from another
 * source cannot be rendered.
 *
 * This replaces a placeholder that had been serving since the catalogue milestone: it
 * literally said "the menu and ordering arrive with the catalogue milestone" and printed
 * an example price. The client asked why the clean branded URL did not match the QR page
 * - this is the answer.
 */

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';
import { loadLandingPage } from '@/lib/landing-page';
import { LandingView } from './landing-view';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const slug = readTenantSlug(headerStore);
  if (slug === null) return { title: 'Not found' };

  const page = await loadLandingPage(slug);
  if (!page) return { title: 'Not found' };

  return {
    title: `${page.businessName} - Order online`,
    description:
      page.tagline !== '' ? page.tagline : `See the menu and order from ${page.businessName}.`,
  };
}

export default async function LandingPage() {
  const headerStore = await headers();

  /*
   * The slug comes from the proxy, which resolved it from the URL path or the subdomain.
   * If this page is reached without a tenant surface, the proxy missed the rewrite and
   * rendering would be a guess - so it is a 404 rather than an empty page.
   */
  if (headerStore.get(SURFACE_HEADER) !== 'tenant') notFound();
  const slug = readTenantSlug(headerStore);
  if (slug === null) notFound();

  const page = await loadLandingPage(slug);
  if (!page) notFound();

  return <LandingView page={page} />;
}
