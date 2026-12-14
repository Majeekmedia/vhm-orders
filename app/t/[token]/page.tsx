/**
 * The page a guest reaches by scanning a QR code.
 *
 * URL shape: `/<slug>/t/<token>` — rewritten by the proxy to `/t/<token>` with the
 * tenant slug in a header. The token identifies one physical sticker; the slug is
 * verified against it in the loader, so a token from another business is refused.
 *
 * ## Why the cart lives in the browser
 *
 * A cart is scratch state, not a record. It holds only item ids and quantities — never
 * prices — so nothing in it can influence what is charged. Prices shown in the cart are
 * for display; the server recomputes them at checkout and its number wins.
 */

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';
import { isWellFormedQrToken } from '@/lib/venues';
import { loadMenuForServicePoint } from '@/lib/customer-menu';
import { CustomerOrder } from './customer-order';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  // A scanned table QR should never be indexed; the same menu is reachable from the
  // business page and one copy is enough.
  robots: { index: false, follow: false },
};

export default async function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  // A malformed token is not worth a database round trip.
  if (!isWellFormedQrToken(token)) notFound();

  const headerStore = await headers();

  /*
   * The slug comes from the proxy, which resolved it from the URL path. If this page is
   * reached without a tenant surface, the proxy missed the rewrite and rendering would
   * be a guess — so it is a 404 rather than "the first business" or an empty menu.
   */
  if (headerStore.get(SURFACE_HEADER) !== 'tenant') notFound();
  const slug = readTenantSlug(headerStore);
  if (slug === null) notFound();

  const menu = await loadMenuForServicePoint(slug, token);
  if (!menu) notFound();

  return (
    <CustomerOrder
      slug={slug}
      token={token}
      menu={{
        businessName: menu.businessName,
        tagline: menu.tagline,
        primaryColor: menu.primaryColor,
        secondaryColor: menu.secondaryColor,
        servicePointLabel: menu.servicePointLabel,
        servicePointKind: menu.servicePointKind,
        orderable: menu.orderable,
        closedReason: menu.closedReason,
        categories: menu.categories,
        charges: menu.charges,
        joinableBill: menu.joinableBill,
        heroImages: menu.heroImages,
        showFeatured: menu.showFeatured,
        showMenuTabs: menu.showMenuTabs,
      }}
    />
  );
}
