/**
 * Stations page (client decision 2026-12-24).
 *
 * Guard: `station.manage`. A station is where an order line is prepared — Bar, Kitchen,
 * Hotel Kitchen. The owner adds, renames and removes stations here and assigns staff to
 * a station, so the board shows each person only their station's tickets.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { VenueStationExplainer } from '../venue-station-explainer';
import { allows } from '@/lib/policy';
import { canOpenConsolePage } from '@/lib/console-links';
import { getServiceClient } from '@/lib/supabase';
import { StationsManager, type StationView, type StaffOption } from './stations-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Stations — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface StationRow {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

interface MemberRow {
  id: string;
  user_id: string;
  display_name: string;
  status: string;
  is_owner: boolean;
  roles: { name: string } | null;
}

export default async function StationsPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'station.manage')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: stationRows }, { data: memberRows }, { data: assignmentRows }] = await Promise.all([
    supabase
      .from('stations')
      .select('id, name, slug, sort_order, is_active')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<StationRow[]>(),
    supabase
      .from('business_members')
      .select('id, user_id, display_name, status, is_owner, roles ( name )')
      .eq('business_id', business.id)
      .eq('status', 'active')
      .order('display_name')
      .returns<MemberRow[]>(),
    supabase
      .from('member_stations')
      .select('user_id, station_id')
      .eq('business_id', business.id)
      .returns<{ user_id: string; station_id: string }[]>(),
  ]);

  const stationsByUser = new Map<string, string[]>();
  for (const row of assignmentRows ?? []) {
    const list = stationsByUser.get(row.user_id) ?? [];
    list.push(row.station_id);
    stationsByUser.set(row.user_id, list);
  }

  const stations: StationView[] = (stationRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    isActive: row.is_active,
  }));

  const staff: StaffOption[] = (memberRows ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name || 'Unnamed',
    roleName: row.roles?.name ?? 'No role',
    isOwner: row.is_owner,
    stationIds: stationsByUser.get(row.user_id) ?? [],
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/stations" />
        {canOpenConsolePage(context.actor, '/console/staff') && (
  <Link href="/console/staff" style={{ color: 'var(--color-accent)' }}>
    Staff
  </Link>
)}
        {canOpenConsolePage(context.actor, '/console/roles') && (
  <Link href="/console/roles" style={{ color: 'var(--color-accent)' }}>
    Roles
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Stations</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          A station is where an order is prepared — Bar, Kitchen, Hotel Kitchen. Assign
          staff to a station and the board shows them only that station&apos;s tickets: bar
          orders reach the bartender, food orders reach the kitchen.
        </p>
      </header>

      <VenueStationExplainer emphasise="station" />

      <StationsManager
        stations={stations}
        staff={staff}
        canOpenStaff={canOpenConsolePage(context.actor, '/console/staff')}
      />

      <RelatedLinks current="/console/stations" />
    </main>
  );
}
