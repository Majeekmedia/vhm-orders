-- ============================================================================
-- Bartender preset role (client request 2026-12-27)
-- ============================================================================
-- Every business gets a "Bartender" default role, like Manager / Waiter / Kitchen.
-- New businesses get it from `PRESET_ROLES` in `lib/permissions.ts` at provisioning
-- time; this migration backfills businesses that already exist.
--
-- Why a migration as well as the code change: presets are ROWS, so adding one to
-- `PRESET_ROLES` only affects businesses provisioned after the change (the same reason
-- 20261213600000_m4_manager_role_manage.sql exists). Without this, every existing
-- business - Dora's bar included - would still have no Bartender role.
--
-- ## Dora's bar's hand-made Bartender role
--
-- Alex created a role called "Bartender" by hand before the preset existed. It has six
-- permissions and none of them opens the orders board for a station worker:
--
--   booking.read, menu.read, order.prepare, order.serve, service_point.activate,
--   stock.read
--
-- (no order.read.*). A role with no order.read.* leaves its holder with a 404 on
-- /console and /console/orders - which is why switching Blessing to it looked broken
-- (fixed separately by the landing-page change).
--
-- A business can only have one role per name (`unique (business_id, name)`), so a
-- second Bartender cannot be inserted for Dora's bar. Instead the existing role is
-- **completed** from the preset: the permissions it lacks are added, nothing it
-- already has is removed (so the owner's choices are preserved), and it is marked
-- `is_preset = true` so it is the business's default Bartender role from then on.
-- Alex then only has to switch Blessing's role to it.
--
-- Additive and idempotent: safe to re-run, removes nothing.
-- ============================================================================

-- ── 1. Preset Bartender for every provisioned business that has no Bartender ──
-- Only businesses that already have preset roles: a test/junk row with no roles is
-- left alone rather than given a stray role. Matching is case-insensitive so a
-- business that already made a "bartender" role is not given a second one.
insert into roles (business_id, name, is_preset)
select b.id, 'Bartender', true
from businesses b
where exists (
  select 1
  from roles existing
  where existing.business_id = b.id
    and existing.is_preset = true
)
and not exists (
  select 1
  from roles r
  where r.business_id = b.id
    and lower(r.name) = 'bartender'
);

-- ── 2. Give every Bartender role the preset permission set ───────────────────
-- Runs for both the inserted preset and any hand-made Bartender (Dora's bar): it is
-- additive only, so a permission the owner already added is kept, and the preset
-- permissions they lacked are added.
--
-- Mirrors PRESET_ROLES -> 'Bartender' in lib/permissions.ts. Kept in step by the unit
-- test that asserts the preset list; a later change there needs a new migration if
-- existing businesses should follow it.
--
-- Station scope (`order.read.station`) is deliberate: a bartender sees the orders
-- whose tickets route to the station(s) they work (D14), not the whole business.
insert into role_permissions (role_id, permission)
select r.id, p.permission
from roles r
cross join (
  values
    ('menu.read'),
    ('order.read.station'),
    ('order.accept'),
    ('order.prepare'),
    ('order.ready'),
    ('order.serve'),
    ('stock.read'),
    ('task.complete')
) as p(permission)
where lower(r.name) = 'bartender'
on conflict (role_id, permission) do nothing;

-- ── 3. A hand-made Bartender becomes the business's default Bartender ────────
-- There is only one role per (business_id, name), so this is how a business that
-- created its own Bartender (Dora's bar) ends up with the standard template: its role
-- is kept and completed above, and flagged as a preset so it reads as the default.
update roles
set is_preset = true
where lower(name) = 'bartender'
  and is_preset = false;
