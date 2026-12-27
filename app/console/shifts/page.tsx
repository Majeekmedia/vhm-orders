/**
 * Shifts page (FR-044). Guard: `staff.manage`.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { allows } from '@/lib/policy';
import { canOpenConsolePage } from '@/lib/console-links';
import { getServiceClient } from '@/lib/supabase';
import { isShiftActive } from '@/lib/tasks';
import { ShiftsManager, type ShiftView, type StaffOption, type VenueOption } from './shifts-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Shifts â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface ShiftRow {
  id: string;
  venue_id: string;
  staff_id: string;
  starts_at: string;
  ends_at: string;
  venues: { name: string } | null;
}

interface MemberRow {
  user_id: string;
  display_name: string;
}

export default async function ShiftsPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'staff.manage')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: shiftRows }, { data: venueRows }, { data: memberRows }] = await Promise.all([
    supabase
      .from('shifts')
      .select('id, venue_id, staff_id, starts_at, ends_at, venues ( name )')
      .eq('business_id', business.id)
      .order('starts_at')
      .returns<ShiftRow[]>(),
    supabase
      .from('venues')
      .select('id, name')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from('business_members')
      .select('user_id, display_name')
      .eq('business_id', business.id)
      .eq('status', 'active')
      .order('display_name')
      .returns<MemberRow[]>(),
  ]);

  const staffIds = (memberRows ?? []).map((row) => row.user_id);
  const nameById = new Map<string, string>();
  if (staffIds.length > 0) {
    const { data: users } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const user of users?.users ?? []) {
      if (user.id && user.email) nameById.set(user.id, user.email);
    }
  }

  const now = new Date();
  const shifts: ShiftView[] = (shiftRows ?? []).map((row) => ({
    id: row.id,
    venueId: row.venue_id,
    venueName: row.venues?.name ?? 'Venue',
    staffId: row.staff_id,
    staffName: nameById.get(row.staff_id) ?? row.staff_id.slice(0, 8),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    activeNow: isShiftActive({ startsAt: row.starts_at, endsAt: row.ends_at }, now),
  }));

  const venues: VenueOption[] = (venueRows ?? []).map((row) => ({ id: row.id, name: row.name }));
  const staff: StaffOption[] = (memberRows ?? []).map((row) => ({
    id: row.user_id,
    name: row.display_name !== '' ? row.display_name : nameById.get(row.user_id) ?? row.user_id.slice(0, 8),
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/shifts" />
        {canOpenConsolePage(context.actor, '/console/staff') && (
  <Link href="/console/staff" style={{ color: 'var(--color-accent)' }}>
    Staff
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Shifts</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Who is on duty at each venue and when. Only staff on an active shift appear in
          the station board&apos;s assignment list.
        </p>
      </header>

      <ShiftsManager shifts={shifts} venues={venues} staff={staff} />

      <RelatedLinks current="/console/shifts" />
    </main>
  );
}
