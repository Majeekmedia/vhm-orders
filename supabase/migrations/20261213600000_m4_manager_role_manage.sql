-- ============================================================================
-- M4 · Give the Manager preset `role.manage`
-- ============================================================================
-- ## Why a migration, not just a code change
--
-- Preset roles are **rows**, not a hardcoded list — that is what makes them editable.
-- So changing `PRESET_ROLES` in `lib/permissions.ts` only affects businesses
-- provisioned *after* the change. Every existing business keeps the permission set it
-- was created with.
--
-- That is normally the right behaviour: a platform update must not silently widen
-- everyone's permissions. But `role.manage` is different — without it, a manager
-- cannot open the role editor at all, and the whole point of this milestone is that a
-- business can design its own roles.
--
-- So this migration is a deliberate, one-off **widening** for existing businesses. It
-- is idempotent and additive only: it adds one permission to a role that already has
-- `staff.manage`, which is the same trust boundary. Nothing is removed, and no business
-- loses access to anything.
--
-- Note: the **owner** does not depend on this. `buildActor` grants an owner every
-- permission regardless of their role, precisely so that an owner can never be locked
-- out of the console that lets them fix a role.
--
-- ## Why not simply backfill every preset for every business
--
-- Because a business may have already customised their presets. Re-syncing would
-- silently undo that work. Only the one permission that gates a new feature is added.
-- ============================================================================

insert into role_permissions (role_id, permission)
select r.id, 'role.manage'
from roles r
where r.is_preset = true
  and r.name = 'Manager'
  -- Only where they already hold the neighbouring trust boundary, and only if absent.
  and exists (
    select 1 from role_permissions rp
    where rp.role_id = r.id and rp.permission = 'staff.manage'
  )
  and not exists (
    select 1 from role_permissions rp2
    where rp2.role_id = r.id and rp2.permission = 'role.manage'
  )
on conflict (role_id, permission) do nothing;

comment on table role_permissions is
  'Permission set per role. Presets are rows, not constants: a business may edit any of them. lib/roles.ts bounds what an actor may grant.';
