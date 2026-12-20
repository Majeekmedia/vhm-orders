/**
 * Customer order status page (FR-063).
 *
 * Public by unguessable token: the URL carries the 128-bit `status_token`. The tenant
 * slug comes from the proxy, and both must match the order, so another business's
 * token resolves to nothing. No account required.
 */

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';
import { loadPublicOrderStatus } from '@/lib/order-status-loader';
import { StatusView } from './status-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Order status',
  robots: { index: false, follow: false },
};

export default async function OrderStatusPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const headerStore = await headers();
  if (headerStore.get(SURFACE_HEADER) !== 'tenant') notFound();
  const slug = readTenantSlug(headerStore);
  if (slug === null) notFound();

  const order = await loadPublicOrderStatus(slug, token);
  if (!order) notFound();

  return <StatusView initial={order} />;
}
