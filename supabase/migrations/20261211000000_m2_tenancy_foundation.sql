-- ============================================================================
-- M2 · Tenancy foundation
-- ============================================================================
-- Businesses, venues, service points, membership, roles and RLS.
--
-- Conventions used throughout:
--   * Money is BIGINT kobo. Never NUMERIC, never float.
--   * Every business-owned table carries business_id.
--   * RLS is enabled on every table that holds tenant data. It is the second
--     lock; lib/policy.ts is the first.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ── Enums ───────────────────────────────────────────────────────────────────

do $$ begin
  create type business_status as enum ('pending', 'active', 'suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type venue_kind as enum ('restaurant', 'bar', 'hotel', 'court');
exception when duplicate_object then null; end $$;

do $$ begin
  create type service_point_kind as enum ('table', 'room', 'court', 'counter');
exception when duplicate_object then null; end $$;

do $$ begin
  create type service_point_status as enum ('inactive', 'active');
exception when duplicate_object then null; end $$;

do $$ begin
  create type member_status as enum ('invited', 'active', 'disabled');
exception when duplicate_object then null; end $$;

-- ── updated_at trigger ──────────────────────────────────────────────────────

create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ── businesses ──────────────────────────────────────────────────────────────

create table if not exists businesses (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null,
  name                text not null,
  status              business_status not null default 'pending',
  currency            char(3) not null default 'NGN',
  timezone            text not null default 'Africa/Lagos',
  -- Branding is stored published/pending separately so a preview never leaks to
  -- the live customer site before the owner publishes it (FR-007).
  branding            jsonb not null default '{}'::jsonb,
  published_branding  jsonb,
  theme_version       integer not null default 0,
  -- Commission override. NULL means "use the platform default schedule".
  commission_override jsonb,
  service_fee_kobo    bigint not null default 5000,
  reserve_pct_bps     integer not null default 500,
  payout_min_kobo     bigint not null default 500000,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint businesses_slug_format check (
    slug = lower(slug)
    and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and char_length(slug) between 3 and 40
  ),
  constraint businesses_currency_upper check (currency = upper(currency)),
  constraint businesses_service_fee_non_negative check (service_fee_kobo >= 0),
  constraint businesses_reserve_bps_range check (reserve_pct_bps between 0 and 10000),
  constraint businesses_payout_min_non_negative check (payout_min_kobo >= 0)
);

create unique index if not exists businesses_slug_key on businesses (slug);

drop trigger if exists businesses_set_updated_at on businesses;
create trigger businesses_set_updated_at
  before update on businesses
  for each row execute function set_updated_at();

-- ── roles and permissions (FR-041) ──────────────────────────────────────────

create table if not exists roles (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  name        text not null,
  is_preset   boolean not null default false,
  created_at  timestamptz not null default now(),

  constraint roles_name_not_blank check (length(trim(name)) > 0),
  unique (business_id, name)
);

create table if not exists role_permissions (
  role_id    uuid not null references roles (id) on delete cascade,
  permission text not null,
  primary key (role_id, permission)
);

-- ── business members ────────────────────────────────────────────────────────

create table if not exists business_members (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references businesses (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role_id      uuid not null references roles (id) on delete restrict,
  display_name text not null default '',
  phone        text,
  status       member_status not null default 'invited',
  is_owner     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  unique (business_id, user_id)
);

drop trigger if exists business_members_set_updated_at on business_members;
create trigger business_members_set_updated_at
  before update on business_members
  for each row execute function set_updated_at();

create index if not exists business_members_user_idx on business_members (user_id);

-- ── venues ──────────────────────────────────────────────────────────────────

create table if not exists venues (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references businesses (id) on delete cascade,
  name           text not null,
  kind           venue_kind not null,
  timezone       text not null default 'Africa/Lagos',
  opening_hours  jsonb not null default '{}'::jsonb,
  theme_override jsonb,
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint venues_name_not_blank check (length(trim(name)) > 0)
);

create index if not exists venues_business_idx on venues (business_id);

drop trigger if exists venues_set_updated_at on venues;
create trigger venues_set_updated_at
  before update on venues
  for each row execute function set_updated_at();

-- ── service points (FR-015, FR-016) ─────────────────────────────────────────

create table if not exists service_points (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references venues (id) on delete cascade,
  -- Denormalised for RLS and cheap tenant filtering. Kept in sync by trigger so
  -- a policy never needs a join.
  business_id uuid not null references businesses (id) on delete cascade,
  kind        service_point_kind not null,
  label       text not null,
  -- Unguessable QR token. Not sequential: a sequential token would let a stranger
  -- enumerate every table in every venue.
  -- pgcrypto lives in the `extensions` schema on Supabase, not `public`, so
  -- gen_random_bytes must be schema-qualified.
  qr_token    text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  status      service_point_status not null default 'inactive',
  capacity    integer,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint service_points_label_not_blank check (length(trim(label)) > 0),
  constraint service_points_capacity_positive check (capacity is null or capacity > 0),
  constraint service_points_qr_token_len check (char_length(qr_token) >= 16),
  unique (venue_id, label)
);

create unique index if not exists service_points_qr_token_key on service_points (qr_token);
create index if not exists service_points_venue_idx on service_points (venue_id);
create index if not exists service_points_business_idx on service_points (business_id);

drop trigger if exists service_points_set_updated_at on service_points;
create trigger service_points_set_updated_at
  before update on service_points
  for each row execute function set_updated_at();

-- Keep service_points.business_id consistent with its venue. Without this, a bug
-- could attach a service point to one business while its venue belongs to another
-- and the RLS policy would authorise the wrong tenant.
create or replace function service_points_sync_business_id()
returns trigger
language plpgsql
as $$
declare
  venue_business uuid;
begin
  select business_id into venue_business from venues where id = new.venue_id;
  if venue_business is null then
    raise exception 'service point references a venue that does not exist';
  end if;
  new.business_id = venue_business;
  return new;
end;
$$;

drop trigger if exists service_points_sync_business on service_points;
create trigger service_points_sync_business
  before insert or update of venue_id on service_points
  for each row execute function service_points_sync_business_id();

-- ── Helper functions used by RLS ────────────────────────────────────────────
-- SECURITY DEFINER so a policy can ask "which business does this user belong to"
-- without recursing back through business_members' own policy.

create or replace function current_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select business_id
  from business_members
  where user_id = auth.uid()
    and status = 'active';
$$;

create or replace function has_business_access(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from business_members
    where user_id = auth.uid()
      and business_id = target
      and status = 'active'
  );
$$;

-- ── Row Level Security ──────────────────────────────────────────────────────
-- The application connects with the service role for server-side work, which
-- bypasses RLS. RLS protects the paths that use the anon/user JWT: a browser
-- request that somehow reaches PostgREST directly, or a future client-side query.

alter table businesses       enable row level security;
alter table roles            enable row level security;
alter table role_permissions enable row level security;
alter table business_members enable row level security;
alter table venues           enable row level security;
alter table service_points   enable row level security;

-- businesses: a member may read their own business. Nobody may write through RLS;
-- provisioning happens server-side with the service role and its own policy check.
drop policy if exists businesses_member_read on businesses;
create policy businesses_member_read on businesses
  for select to authenticated
  using (has_business_access(id));

drop policy if exists roles_member_read on roles;
create policy roles_member_read on roles
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists role_permissions_member_read on role_permissions;
create policy role_permissions_member_read on role_permissions
  for select to authenticated
  using (
    exists (
      select 1 from roles r
      where r.id = role_permissions.role_id
        and has_business_access(r.business_id)
    )
  );

drop policy if exists members_read on business_members;
create policy members_read on business_members
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists venues_member_read on venues;
create policy venues_member_read on venues
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists service_points_member_read on service_points;
create policy service_points_member_read on service_points
  for select to authenticated
  using (has_business_access(business_id));

-- ── Platform admins ─────────────────────────────────────────────────────────
-- Kept in a separate table rather than a boolean on a profile, so being a
-- platform admin requires an explicit, auditable grant.

create table if not exists platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  name       text not null default '',
  created_at timestamptz not null default now()
);

alter table platform_admins enable row level security;

drop policy if exists platform_admins_self_read on platform_admins;
create policy platform_admins_self_read on platform_admins
  for select to authenticated
  using (user_id = auth.uid());

create or replace function is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;

-- ── Signup requests (FR-005, FR-006) ────────────────────────────────────────

create table if not exists signup_requests (
  id            uuid primary key default gen_random_uuid(),
  business_name text not null,
  contact_name  text not null,
  email         text not null,
  phone         text not null,
  business_type text,
  venue_count   integer,
  message       text,
  status        text not null default 'pending',
  decided_by    uuid references auth.users (id) on delete set null,
  reason        text,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,

  constraint signup_requests_status_valid
    check (status in ('pending', 'approved', 'rejected')),
  constraint signup_requests_venue_count_positive
    check (venue_count is null or venue_count > 0)
);

-- One open request per email. Re-submitting the form must not create a queue of
-- duplicates for the super admin to wade through.
create unique index if not exists signup_requests_one_pending_per_email
  on signup_requests (lower(email))
  where status = 'pending';

alter table signup_requests enable row level security;

-- No anon/user policy at all: creation happens through a server action using the
-- service role after validation and rate limiting. Absence of a policy means no
-- direct client access, which is what we want.
drop policy if exists signup_requests_admin_read on signup_requests;
create policy signup_requests_admin_read on signup_requests
  for select to authenticated
  using (is_platform_admin());

-- ── Audit log (FR-062) ──────────────────────────────────────────────────────

create table if not exists audit_log (
  id             bigserial primary key,
  actor_id       uuid references auth.users (id) on delete set null,
  business_id    uuid references businesses (id) on delete set null,
  action         text not null,
  entity         text not null,
  entity_id      text,
  before         jsonb,
  after          jsonb,
  ip             inet,
  correlation_id text,
  created_at     timestamptz not null default now()
);

create index if not exists audit_log_business_created_idx
  on audit_log (business_id, created_at desc);
create index if not exists audit_log_actor_idx on audit_log (actor_id, created_at desc);

alter table audit_log enable row level security;

drop policy if exists audit_log_admin_read on audit_log;
create policy audit_log_admin_read on audit_log
  for select to authenticated
  using (is_platform_admin());

drop policy if exists audit_log_member_read on audit_log;
create policy audit_log_member_read on audit_log
  for select to authenticated
  using (business_id is not null and has_business_access(business_id));

-- The audit log is append-only. Deny mutation to every role, including the
-- service role, so no code path — buggy or malicious — can rewrite history.
create or replace function audit_log_is_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_log is append-only; corrections must be new rows';
end;
$$;

drop trigger if exists audit_log_no_update on audit_log;
create trigger audit_log_no_update
  before update or delete on audit_log
  for each row execute function audit_log_is_append_only();

comment on table businesses is
  'Tenant root. One owner login sees all venues (design.md, tenancy model).';
comment on column service_points.qr_token is
  'Unguessable per-point token. Sequential ids would let a stranger enumerate tables.';
comment on column businesses.service_fee_kobo is
  'Customer-facing flat fee. NOT commissionable (requirements business rule 16).';
comment on table audit_log is
  'Append-only. UPDATE and DELETE are blocked by trigger for every role.';
