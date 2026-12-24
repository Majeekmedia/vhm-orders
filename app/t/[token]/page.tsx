/**
 * The page a guest reaches by scanning a QR code.
 *
 * URL shape: `/<slug>/t/<token>` — rewritten by the proxy to `/t/<token>` with the
 * tenant slug in a header. The token is the VENUE's token (client decision 2026-12-24):
 * one QR per venue, printed as many times as the owner likes and stuck wherever guests
 * are. A legacy per-table sticker token still resolves here - it opens the same venue
 * page with that table already chosen.
 *
 * ## What happens on the page
 *
 *   1. The venue's menu is shown straight away.
 *   2. If the venue has tables and `venues.ask_table_on_scan` is on, the guest is asked
 *      which table they are at before they can order. The answer rides in `?table=` and
 *      is recorded on the order.
 *   3. A venue with no tables (a court, a hotel desk) never asks.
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
import { loadQrScanMenu } from '@/lib/customer-menu';
import { lookupTenant } from '@/lib/tenant-lookup';
import { NotTakingOrders } from '@/components/not-taking-orders';
import { CustomerOrder } from './customer-order';
import { AskTableDialog } from './ask-table-dialog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  // A scanned QR should never be indexed; the same menu is reachable from the business
  // page and one copy is enough.
  robots: { index: false, follow: false },
};

export default async function ScanPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ table?: string | string[] }>;
}) {
  const { token } = await params;
  const query = searchParams !== undefined ? await searchParams : {};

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

  const tableParam = typeof query.table === 'string' && query.table !== '' ? query.table : null;
  const menu = await loadQrScanMenu(slug, token, tableParam);
  if (!menu) {
    /*
     * The menu loader returns null for an unknown token, a token from another business,
     * and a suspended business. A guest who scanned a sticker deserves the last case
     * spelled out (FR-003) instead of a 404 that reads as a broken QR code. The extra
     * lookup runs only on this null path.
     */
    const tenant = await lookupTenant(slug);
    if (!tenant.found && (tenant.reason === 'suspended' || tenant.reason === 'pending')) {
      return <NotTakingOrders businessName={tenant.name ?? null} reason={tenant.reason} />;
    }
    notFound();
  }

  return (
    <>
      {/*
        The ask-table prompt sits above the menu. Until a table is chosen the guest can
        still browse, but the dialog blocks the cart - the order needs a table to be
        carried to. Choosing navigates to `?table=<id>` so the server re-renders with the
        table established.
      */}
      {menu.needsTable && menu.tables.length > 0 && (
        <AskTableDialog
          slug={slug}
          token={token}
          venueName={menu.venueName}
          tables={menu.tables}
        />
      )}

      <CustomerOrder
        slug={slug}
        token={token}
        tableId={menu.chosenTable?.id ?? null}
        menu={{
          businessName: menu.businessName,
          logoUrl: menu.logoUrl,
          tagline: menu.tagline,
          primaryColor: menu.primaryColor,
          secondaryColor: menu.secondaryColor,
          servicePointLabel: menu.servicePointLabel,
          servicePointKind: menu.servicePointKind,
          aboutText: menu.aboutText,
          openingHours: menu.openingHours,
          contactPhone: menu.contactPhone,
          socialLinks: menu.socialLinks,
          menuLayout: menu.menuLayout,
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
    </>
  );
}
