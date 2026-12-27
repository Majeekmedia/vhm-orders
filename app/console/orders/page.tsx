/**
 * Staff orders page (FR-020 – FR-022, FR-037, FR-038, FR-040).
 *
 * Guard: `order.read.all` or `order.read.venue`. The board is live (FR-038): a client
 * wrapper polls a lightweight endpoint built from the same loader, so a reconnect or a
 * refresh always restores the current queue from the server (FR-040).
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { allows } from '@/lib/policy';
import { canOpenConsolePage } from '@/lib/console-links';
import { loadBoard } from '@/lib/board-loader';
import { ConsoleBackLink } from '../back-link';
import { LiveOrderBoard } from './live-order-board';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Orders — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

export default async function OrdersPage() {
  const context = await getConsoleContext();
  if (!context) notFound();

  const { business, actor } = context;
  /*
   * Any of the three ways to see orders: whole business, their venues, or their station
   * (a cook or bartender is assigned a station and sees only its tickets). A station
   * worker could not open this board at all before - the Kitchen role holds only
   * `order.read.station`.
   */
  const canRead =
    allows(actor, 'order.read.all') ||
    allows(actor, 'order.read.venue') ||
    allows(actor, 'order.read.station');
  if (!canRead) notFound();

  const data = await loadBoard(context);
  if (!data) notFound();

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav
        className="console-top-links"
        style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}
      >
        {/* Only links whose page this member may actually open. A waiter has no
            venue.manage, so "Venues and QR codes" used to be shown and 404ed. The
            console link goes to the member's real home: the overview for a manager,
            nothing for a shift worker (their home IS this board). */}
        <ConsoleBackLink actor={actor} current="/console/orders" />
        {canOpenConsolePage(actor, '/console/venues') && (
          <Link href="/console/venues" style={{ color: 'var(--color-accent)' }}>
            Venues and QR codes
          </Link>
        )}
        {/* FR-023: only offered when the role can actually take an order. */}
        {allows(actor, 'order.create.staff') && (
          <Link href="/console/orders/take" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
            Take an order
          </Link>
        )}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Orders</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Live orders for {business.name}. The board updates on its own.
        </p>
      </header>

      <LiveOrderBoard
        initial={data}
        can={{
          closeSession: allows(actor, 'session.close'),
          takeOrder: allows(actor, 'order.create.staff'),
        }}
      />
    </main>
  );
}
