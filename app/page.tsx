/**
 * Root page.
 *
 * One route serves all three surfaces, branching on the headers the middleware
 * set. This is deliberate: the alternative — separate route groups both claiming
 * `/` — is a routing conflict in the App Router.
 *
 * The surface is read from `x-vhm-surface`, which middleware always overwrites
 * from the resolved host. It is never read from the URL, a cookie or a query
 * parameter, so a visitor cannot choose their own surface.
 */

import { headers } from 'next/headers';
import { SURFACE_HEADER, readTenantSlug } from '@/lib/tenant-headers';

export const dynamic = 'force-dynamic';

export default async function RootPage() {
  const headerStore = await headers();
  const surface = headerStore.get(SURFACE_HEADER);
  const slug = readTenantSlug(headerStore);

  if (surface === 'tenant' && slug !== null) {
    return (
      <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem', maxWidth: '40rem' }}>
        <h1>{slug}</h1>
        <p>
          This is the customer ordering site for <strong>{slug}</strong>.
        </p>
        <p style={{ fontSize: '0.875rem', color: '#555' }}>
          Menu and ordering arrive with the catalogue milestone.
        </p>
        <footer style={{ marginTop: '3rem', fontSize: '0.75rem', color: '#666' }}>
          Powered by Village Headmaster
        </footer>
      </main>
    );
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

  // Middleware 404s unknown hosts, so this is only reachable if middleware is
  // bypassed. Fail closed rather than guessing a surface.
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <h1>Not found</h1>
    </main>
  );
}
