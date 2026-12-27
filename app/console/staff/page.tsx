/**
 * Staff page (FR-042, FR-043).
 *
 * Guard: `staff.manage`. A waiter must not be able to invite people or disable
 * accounts â€” the permission exists separately from `menu.edit` precisely so a kitchen
 * lead can be given one without the other.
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
import { checkUsability } from '@/lib/invitations';
import { filterValidPermissions } from '@/lib/permissions';
import { permissionsActorCannotAssign } from '@/lib/roles';
import {
  StaffManager,
  type InvitationView,
  type MemberView,
  type RoleOption,
  type VenueOption,
} from './staff-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Staff â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface MemberRow {
  id: string;
  user_id: string;
  display_name: string;
  status: 'invited' | 'active' | 'disabled';
  is_owner: boolean;
  role_id: string;
  roles: { name: string; role_permissions: { permission: string }[] } | null;
}

interface InvitationRow {
  id: string;
  email: string;
  display_name: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  roles: { name: string } | null;
}

interface RoleRow {
  id: string;
  name: string;
  role_permissions: { permission: string }[];
}

export default async function StaffPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'staff.manage')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [
    { data: memberRows },
    { data: invitationRows },
    { data: roleRows },
    { data: venueRows },
    { data: assignmentRows },
    { data: overrideRows },
  ] = await Promise.all([
    supabase
      .from('business_members')
      .select('id, user_id, display_name, status, is_owner, role_id, roles ( name, role_permissions ( permission ) )')
      .eq('business_id', business.id)
      .order('is_owner', { ascending: false })
      .returns<MemberRow[]>(),
    supabase
      .from('invitations')
      .select('id, email, display_name, status, expires_at, roles ( name )')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(50)
      .returns<InvitationRow[]>(),
    supabase
      .from('roles')
      .select('id, name, role_permissions ( permission )')
      .eq('business_id', business.id)
      .order('name')
      .returns<RoleRow[]>(),
    supabase
      .from('venues')
      .select('id, name')
      .eq('business_id', business.id)
      .order('sort_order')
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from('member_venues')
      .select('user_id, venue_id')
      .eq('business_id', business.id)
      .returns<{ user_id: string; venue_id: string }[]>(),
    supabase
      .from('member_permission_overrides')
      .select('user_id, permission, granted')
      .eq('business_id', business.id)
      .returns<{ user_id: string; permission: string; granted: boolean }[]>(),
  ]);

  const venuesByUser = new Map<string, string[]>();
  for (const row of assignmentRows ?? []) {
    const list = venuesByUser.get(row.user_id) ?? [];
    list.push(row.venue_id);
    venuesByUser.set(row.user_id, list);
  }

  /*
   * Per-member permission overrides (client decision 2026-12-24), grouped by user so the
   * per-person editor can show what differs from the role.
   */
  const overridesByUser = new Map<string, { permission: string; granted: boolean }[]>();
  for (const row of overrideRows ?? []) {
    const list = overridesByUser.get(row.user_id) ?? [];
    list.push({ permission: row.permission, granted: row.granted });
    overridesByUser.set(row.user_id, list);
  }

  /*
   * Member emails live in `auth.users`, not in `business_members`. One lookup for the
   * whole page rather than one per row â€” a business with 40 staff would otherwise make
   * 40 auth calls to render a list.
   */
  const userIds = (memberRows ?? []).map((row) => row.user_id);
  const emailById = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: userList } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const user of userList?.users ?? []) {
      if (user.email && userIds.includes(user.id)) emailById.set(user.id, user.email);
    }
  }

  const members: MemberView[] = (memberRows ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    email: emailById.get(row.user_id) ?? '(unknown)',
    roleId: row.role_id,
    roleName: row.roles?.name ?? '(no role)',
    rolePermissions: (row.roles?.role_permissions ?? []).map((p) => p.permission),
    permissionOverrides: overridesByUser.get(row.user_id) ?? [],
    status: row.status,
    isOwner: row.is_owner,
    venueIds: venuesByUser.get(row.user_id) ?? [],
  }));

  const now = new Date();
  const invitations: InvitationView[] = (invitationRows ?? []).map((row) => ({
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    roleName: row.roles?.name ?? '(no role)',
    status: row.status,
    expiresAt: row.expires_at,
    // Computed, not read from the status column: expiry is a fact about the clock, and
    // a cleanup job that has not run yet must not make an old invitation look live.
    isExpired: checkUsability({ status: row.status, expiresAt: row.expires_at }, now) === 'expired',
  }));

  const roles: RoleOption[] = (roleRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    permissionCount: row.role_permissions.length,
    // Offered in the assign controls only when this actor could hand it over.
    assignable:
      permissionsActorCannotAssign(
        actor.permissions,
        actor.isOwner,
        filterValidPermissions(row.role_permissions.map((p) => p.permission)),
      ).length === 0,
  }));

  const canManageRoles = allows(actor, 'role.manage');

  const venues: VenueOption[] = (venueRows ?? []).map((row) => ({ id: row.id, name: row.name }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/staff" />
        {canOpenConsolePage(context.actor, '/console/roles') && (
          <Link href="/console/roles" style={{ color: 'var(--color-accent)' }}>
            Roles and permissions
          </Link>
        )}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Staff</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Who can sign in to {business.name}, and what they are allowed to do.
        </p>
      </header>

      <StaffManager
        members={members}
        invitations={invitations}
        roles={roles}
        venues={venues}
        currentUserId={actor.userId}
        canManageRoles={canManageRoles}
      />

      <RelatedLinks current="/console/staff" />
    </main>
  );
}
