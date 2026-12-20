/**
 * Lightweight status JSON for the customer status page (FR-063).
 *
 * The page polls this every few seconds. It returns only the status fields — never the
 * phone, notes or another party's data — and authorises on tenant + status token, so a
 * wrong token or tenant is a plain 404 with no hint.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';
import { loadPublicOrderStatus } from '@/lib/order-status-loader';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  const { token } = await context.params;

  const surface = request.headers.get(SURFACE_HEADER);
  const slug = readTenantSlug(request.headers);
  if (surface !== 'tenant' || slug === null) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const order = await loadPublicOrderStatus(slug, token);
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  return NextResponse.json(
    {
      fulfilmentStatus: order.fulfilmentStatus,
      paymentStatus: order.paymentStatus,
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}
