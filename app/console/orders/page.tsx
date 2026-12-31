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
import { RelatedLinks } from '../related-links';
import { LiveOrderBoard } from './live-order-board';
import type { BoardScopeHint } from './order-board';
import { getServiceClient } from '@/lib/supabase';
import { orderScopeFor } from '@/lib/venue-scope';

/**
 * What the board is limited to for this member, or null when they see everything.
 *
 * Resolved from the same `orderScopeFor` the loader filters with, so the sentence cannot
 * disagree with what is actually on screen. When the scope names ids (stations or
 * venues) those ids are turned back into names, because a worker does not know their
 * station's uuid - the empty board has to say "Bar", not a uuid that means nothing.
 */
async function resolveBoardScopeHint(
  actor: Parameters<typeof orderScopeFor>[0],
  data: { readonly stations: readonly { readonly id: string; readonly name: string }[] },
): Promise<BoardScopeHint | null> {
  const scope = orderScopeFor(actor);
  if (scope.kind === 'all') return null;

  if (scope.kind === 'stations') {
    const names = data.stations
      .filter((station) => scope.stationIds.has(station.id))
      .map((station) => station.name);
    return { kind: 'station', names };
  }

  if (scope.venueIds.size === 0) return { kind: 'venue', names: [] };

  const supabase = getServiceClient();
  const { data: venues } = await supabase
    .from('venues')
    .select('id, name')
    .eq('business_id', actor.businessId)
    .returns<{ id: string; name: string }[]>();
  const names = (venues ?? [])
    .filter((venue) => scope.venueIds.has(venue.id))
    .map((venue) => venue.name);
  return { kind: 'venue', names };
}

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

  /*
   * Why the board might look empty to this member.
   *
   * A station worker (bartender, cook) only sees tickets for their stations, and a
   * venue-scoped member only their venues. When the kitchen has a queue and the bar does
   * not, an empty board with no explanation reads as a broken product (client feedback,
   * 2026-12-27). So the board says which scope it is showing - and, for a station worker
   * with no station assigned yet, that is the actionable case: "ask the owner to add you
   * to a station".
   */
  const boardScopeHint = await resolveBoardScopeHint(actor, data);

  return (
    <main style={{ display: 'grid', gap: 'var(--space-4)' }}>
      {/*
       * Only links whose page this member may actually open. A waiter has no
       * venue.manage, so "Venues and QR codes" used to be shown and 404ed. The console
       * link goes to the member's real home: the overview for a manager, nothing for a
       * shift worker (their home IS this board).
       */}
      <nav style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.875rem' }}>
        <ConsoleBackLink actor={actor} current="/console/orders" />
        {canOpenConsolePage(actor, '/console/venues') && (
          <Link href="/console/venues" style={{ color: 'var(--color-accent)' }}>
            Venues and QR codes
          </Link>
        )}
      </nav>

      <header className="vhs-head">
        <div style={{ minWidth: 0 }}>
          <h1>Orders</h1>
          <p>Live orders for {business.name}. The board updates on its own.</p>
        </div>
        {/* FR-023: only offered when the role can actually take an order. On a phone
            this is the main thing a waiter reaches for, so it is a real button here. */}
        {allows(actor, 'order.create.staff') && (
          <div className="vhs-head-actions">
            <Link href="/console/orders/take" className="vhs-btn vhs-btn-primary">
              Take an order
            </Link>
          </div>
        )}
      </header>

      <LiveOrderBoard
        initial={data}
        scopeHint={boardScopeHint}
        can={{
          closeSession: allows(actor, 'session.close'),
          takeOrder: allows(actor, 'order.create.staff'),
        }}
      />

      <RelatedLinks current="/console/orders" />
    </main>
  );
}
