-- ============================================================================
-- M4 · Staff venue assignment
-- ============================================================================
-- A staff member may be assigned to one or more venues (FR-042). A waiter scoped to
-- the bar must not reach restaurant orders, and that scope is data, not a role name.
--
-- Venue scope is written here rather than as a column on business_members because a
-- member legitimately covers several venues, and a comma-separated column would make
-- "is this venue in scope" untestable and unindexable.
-- ============================================================================

create table if not exists member_venues (
  business_id uuid not null references businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  venue_id    uuid not null references venues (id) on delete cascade,
  created_at  timestamptz not null default now(),

  primary key (business_id, user_id, venue_id)
);

create index if not exists member_venues_user_idx on member_venues (user_id);
create index if not exists member_venues_venue_idx on member_venues (venue_id);

alter table member_venues enable row level security;

-- A member may read their own assignments; managers may read their business's.
drop policy if exists member_venues_self_read on member_venues;
create policy member_venues_self_read on member_venues
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists member_venues_business_read on member_venues;
create policy member_venues_business_read on member_venues
  for select to authenticated
  using (has_business_access(business_id));

-- A venue assignment must belong to the same business as the venue. Without this a
-- bug could grant scope over another tenant's venue, and the policy layer would
-- believe it because the row exists.
create or replace function member_venues_sync_business()
returns trigger
language plpgsql
as $$
declare
  venue_business uuid;
begin
  select business_id into venue_business from venues where id = new.venue_id;
  if venue_business is null then
    raise exception 'venue does not exist';
  end if;
  if venue_business <> new.business_id then
    raise exception 'venue % does not belong to business %', new.venue_id, new.business_id;
  end if;
  return new;
end;
$$;

drop trigger if exists member_venues_check_business on member_venues;
create trigger member_venues_check_business
  before insert or update on member_venues
  for each row execute function member_venues_sync_business();

comment on table member_venues is
  'Venue scope for staff (FR-042). Absence of a row means no access to that venue.';
