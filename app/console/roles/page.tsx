/**
 * Roles page (FR-041).
 *
 * Guard: `role.manage`. Deliberately separate from `staff.manage` â€” a business may want
 * a shift supervisor who can onboard people without being able to redesign what anyone
 * is allowed to do.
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
import { filterValidPermissions, type Permission } from '@/lib/permissions';
import { RoleManager, type RoleView } from './role-manager';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Roles â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface RoleRow {
  id: string;
  name: string;
  is_preset: boolean;
  role_permissions: { permission: string }[];
}

export default async function RolesPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'role.manage')) notFound();

  const { business, actor } = context;
  const supabase = getServiceClient();

  const [{ data: roleRows }, { data: memberRows }] = await Promise.all([
    supabase
      .from('roles')
      .select('id, name, is_preset, role_permissions ( permission )')
      .eq('business_id', business.id)
      .order('is_preset', { ascending: false })
      .order('name')
      .returns<RoleRow[]>(),
    supabase
      .from('business_members')
      .select('role_id')
      .eq('business_id', business.id)
      .returns<{ role_id: string }[]>(),
  ]);

  /*
   * Member counts per role, computed here rather than with a group-by: one query for all
   * memberships is cheaper than N queries, and the dataset is small by nature â€” a
   * business has tens of staff, not thousands.
   */
  const countByRole = new Map<string, number>();
  for (const row of memberRows ?? []) {
    countByRole.set(row.role_id, (countByRole.get(row.role_id) ?? 0) + 1);
  }

  const roles: RoleView[] = (roleRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isPreset: row.is_preset,
    permissions: filterValidPermissions(row.role_permissions.map((p) => p.permission)),
    memberCount: countByRole.get(row.id) ?? 0,
  }));

  const actorPermissions = [...actor.permissions] as Permission[];

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/roles" />
        {canOpenConsolePage(context.actor, '/console/staff') && (
  <Link href="/console/staff" style={{ color: 'var(--color-accent)' }}>
    Staff
  </Link>
)}
      </nav>

      <header style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Roles and permissions</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Decide exactly what each kind of staff member can do at {business.name}. The default
          roles that came with your business are starting points â€” rename them, change what
          they allow, or build your own.
        </p>
      </header>

      {!actor.isOwner && (
        <p
          style={{
            margin: '0 0 1.5rem',
            padding: '0.75rem 1rem',
            background: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning-border)',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: 'var(--color-warning)',
          }}
        >
          You can only give a role permissions that your own role already has. Ask the
          business owner if you need to grant more than that.
        </p>
      )}

      <RoleManager roles={roles} actorPermissions={actorPermissions} isOwner={actor.isOwner} />

      <RelatedLinks current="/console/roles" />
    </main>
  );
}
