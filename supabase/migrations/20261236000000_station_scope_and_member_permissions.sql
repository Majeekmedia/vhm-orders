-- ============================================================================
-- Station scope for staff + per-member permission overrides (client decision 2026-12-24)
-- ============================================================================
-- The client's requirement:
--
--   "the owner can set which staff receives customers orders for each venue... the bar
--    orders go to the bartender, and food orders go to the kitchen staff/cook... the
--    owner should be able to add these staffs account and assign who receives the
--    orders... permissions should be flexible that the owner can easily manage the
--    permissions of a staff member anytime."
--
-- Two things are added:
--
--   1. `member_stations` — which preparation station(s) a staff member works. A
--      bartender is assigned to the Bar station, a cook to the Kitchen station. The
--      board then shows that person only the tickets for their station(s), so bar
--      orders reach the bartender and food orders reach the kitchen.
--
--   2. `member_permission_overrides` — per-person permission changes on top of the
--      role. The role is the base; an override adds or removes one permission for
--      ONE person without touching anyone else on the same role. The owner can change
--      these at any time.
--
-- Additive only: two new tables, no existing row is modified.
-- ============================================================================

-- ── 1. Staff assigned to a station ──────────────────────────────────────────

create table if not exists member_stations (
  business_id uuid not null references businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  station_id  uuid not null references stations (id) on delete cascade,
  created_at  timestamptz not null default now(),

  primary key (business_id, user_id, station_id)
);

create index if not exists member_stations_user_idx on member_stations (user_id);
create index if not exists member_stations_station_idx on member_stations (station_id);

alter table member_stations enable row level security;

drop policy if exists member_stations_self_read on member_stations;
create policy member_stations_self_read on member_stations
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists member_stations_business_read on member_stations;
create policy member_stations_business_read on member_stations
  for select to authenticated
  using (has_business_access(business_id));

/*
 * A station assignment must belong to the same business as the station. Without this a
 * bug could scope a staff member to another tenant's station, and the policy layer
 * would believe it because the row exists.
 */
create or replace function member_stations_sync_business()
returns trigger
language plpgsql
as $$
declare
  station_business uuid;
begin
  select business_id into station_business from stations where id = new.station_id;
  if station_business is null then
    raise exception 'station does not exist';
  end if;
  if station_business <> new.business_id then
    raise exception 'station % does not belong to business %', new.station_id, new.business_id;
  end if;
  return new;
end;
$$;

drop trigger if exists member_stations_check_business on member_stations;
create trigger member_stations_check_business
  before insert or update on member_stations
  for each row execute function member_stations_sync_business();

comment on table member_stations is
  'Which preparation station(s) a staff member works (client decision 2026-12-24). The board shows them only their station''s tickets.';

-- ── 2. Per-member permission overrides ──────────────────────────────────────

create table if not exists member_permission_overrides (
  business_id uuid not null references businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  permission  text not null,
  -- true = grant this permission to this person; false = remove it from this person.
  granted     boolean not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  primary key (business_id, user_id, permission),
  constraint member_permission_overrides_permission_not_blank
    check (char_length(btrim(permission)) > 0)
);

create index if not exists member_permission_overrides_user_idx
  on member_permission_overrides (user_id);

drop trigger if exists member_permission_overrides_set_updated_at on member_permission_overrides;
create trigger member_permission_overrides_set_updated_at
  before update on member_permission_overrides
  for each row execute function set_updated_at();

alter table member_permission_overrides enable row level security;

drop policy if exists member_permission_overrides_self_read on member_permission_overrides;
create policy member_permission_overrides_self_read on member_permission_overrides
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists member_permission_overrides_business_read on member_permission_overrides;
create policy member_permission_overrides_business_read on member_permission_overrides
  for select to authenticated
  using (has_business_access(business_id));

comment on table member_permission_overrides is
  'Per-staff permission changes on top of the role (client decision 2026-12-24). granted=true adds a permission for this one person; granted=false removes one. Effective permissions = role permissions, then these overrides applied.';
