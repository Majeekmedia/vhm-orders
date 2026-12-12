/**
 * Root page — every surface.
 *
 * One route serves all of them, branching on the headers the proxy set. This is
 * deliberate: separate route groups both claiming `/` is a build error in the App
 * Router, and path-based tenants resolve to `/` as well.
 *
 * The surface and slug are read from headers the proxy always overwrites from the
 * resolved host or path. They are never read from the URL, a cookie or a query
 * parameter, so a visitor cannot choose their own tenant.
 *
 * A tenant slug is verified against the database here — the proxy says *which* slug
 * was asked for, not whether it exists. A slug with no active business is a 404.
 */

import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';
import { lookupTenant } from '@/lib/tenant-lookup';
import { TenantStorefront } from '@/components/tenant-storefront';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();

  if (headerStore.get(SURFACE_HEADER) !== 'tenant') {
    return {
      title: 'Village Headmaster Orders',
      description: 'QR ordering for restaurants, bars and hotels.',
    };
  }

  const slug = readTenantSlug(headerStore);
  if (slug === null) return { title: 'Not found' };

  const tenant = await lookupTenant(slug);
  if (!tenant.found) return { title: 'Not found' };

  const tagline = typeof tenant.branding['tagline'] === 'string' ? tenant.branding['tagline'] : '';

  return {
    title: `${tenant.name} — Order online`,
    description: tagline !== '' ? tagline : `Order online from ${tenant.name}.`,
  };
}

export default async function RootPage() {
  const headerStore = await headers();
  const surface = headerStore.get(SURFACE_HEADER);
  const slug = readTenantSlug(headerStore);

  if (surface === 'tenant') {
    // A tenant surface with no slug is a proxy bug. Fail rather than guess.
    if (slug === null) notFound();

    const tenant = await lookupTenant(slug);
    if (!tenant.found) notFound();

    return <TenantStorefront tenant={tenant} />;
  }

  if (surface === 'platform') {
    return (
      <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
        <h1>Village Headmaster — Platform Console</h1>
        <p>Super admin area.</p>
      </main>
    );
  }

  if (surface === 'marketing') {
    return (
      <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem', maxWidth: '40rem' }}>
        <h1>Village Headmaster Orders</h1>
        <p>QR ordering for restaurants, bars and hotels.</p>
        <p style={{ fontSize: '0.875rem', color: '#555' }}>
          Each business has its own page at <code>order.vhm.ng/&lt;business&gt;</code>.
        </p>
      </main>
    );
  }

  // The proxy 404s unknown hosts and paths, so this is only reachable if the proxy
  // is bypassed. Fail closed rather than guessing a surface.
  notFound();
}
