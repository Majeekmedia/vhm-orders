-- ============================================================================
-- Shifts, checklists and one-off tasks (FR-044, FR-045, FR-046, FR-047)
-- ============================================================================
-- FR-044  shifts           — who is on duty at a venue for a period
-- FR-045  checklists       — named set of tasks scoped to a venue, optionally daily
-- FR-046  checklist_completions — who ticked a task and when (cannot be unticked by
--                              someone else)
-- FR-047  tasks            — one-off task assigned to one staff member with a due time
--
-- Shapes follow design.md (Operations block). The additions beyond the design sketch:
--   - `checklist_completions.completed_by_name` snapshots the staff display name so the
--     "staff name shown" acceptance holds even if the member is later renamed/removed.
--   - `tasks.created_by` records the manager who assigned it (audit).
--   - `checklists.recurrence` uses 'daily'/'once' so "optionally recurring daily" is
--     explicit; the instance for a given day is keyed by `shift_date` on completions.
--
-- `staff_id` / `assigned_to` reference `business_members.user_id` (the auth user id),
-- not `business_members.id`, because the board and policy layer key on `user_id`.
-- ============================================================================

-- ── Shifts (FR-044) ────────────────────────────────────────────────────────

create table if not exists shifts (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  venue_id    uuid not null references venues (id) on delete cascade,
  -- The assigned staff member, by auth user id (matches member_venues.user_id).
  staff_id    uuid not null references auth.users (id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),

  constraint shifts_period_valid check (ends_at > starts_at)
);

create index if not exists shifts_venue_period_idx on shifts (business_id, venue_id, starts_at);
create index if not exists shifts_staff_idx on shifts (staff_id, starts_at);

comment on table shifts is
  'Who is on duty at a venue for a period (FR-044). Only staff on an active shift appear in the station board assignment list.';

alter table shifts enable row level security;

-- ── Checklists (FR-045) ────────────────────────────────────────────────────

create table if not exists checklists (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  venue_id    uuid references venues (id) on delete cascade,
  name        text not null,
  -- 'daily' recurs every day (open/close); 'once' is a single instance.
  recurrence  text not null default 'daily',
  status      text not null default 'active',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint checklists_name_not_blank check (char_length(btrim(name)) between 1 and 120),
  constraint checklists_recurrence_valid check (recurrence in ('daily', 'once')),
  constraint checklists_status_valid check (status in ('active', 'archived'))
);

create index if not exists checklists_venue_idx on checklists (business_id, venue_id);

drop trigger if exists checklists_set_updated_at on checklists;
create trigger checklists_set_updated_at
  before update on checklists
  for each row execute function set_updated_at();

alter table checklists enable row level security;

create table if not exists checklist_items (
  id          uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references checklists (id) on delete cascade,
  title       text not null,
  instructions text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),

  constraint checklist_items_title_not_blank check (char_length(btrim(title)) between 1 and 120)
);

create index if not exists checklist_items_checklist_idx on checklist_items (checklist_id, sort_order);

alter table checklist_items enable row level security;

-- ── Checklist completions (FR-046) ─────────────────────────────────────────
-- One row per (item, day). "When a new day starts, a fresh instance exists with all
-- tasks unticked" = no completion row for that item on that date.

create table if not exists checklist_completions (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references businesses (id) on delete cascade,
  checklist_item_id uuid not null references checklist_items (id) on delete cascade,
  -- Nullable: ON DELETE SET NULL clears this when the staff member's account goes.
  staff_id        uuid references auth.users (id) on delete set null,
  -- Snapshot so the manager sees who ticked it even after a rename/removal.
  staff_name      text,
  -- Calendar date the task was completed for (a new day = a new date).
  shift_date      date not null,
  completed_at    timestamptz not null default now(),
  note            text,
  photo_url       text,

  constraint checklist_completions_note_len check (note is null or char_length(note) <= 500),
  -- One completion per item per day; a second tick is refused by this constraint.
  constraint checklist_completions_unique_per_day
    unique (checklist_item_id, shift_date)
);

create index if not exists checklist_completions_day_idx
  on checklist_completions (business_id, shift_date desc);

alter table checklist_completions enable row level security;

-- ── One-off tasks (FR-047) ─────────────────────────────────────────────────

create table if not exists tasks (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  venue_id    uuid references venues (id) on delete set null,
  title       text not null,
  instructions text,
  assigned_to uuid not null references auth.users (id) on delete cascade,
  due_at      timestamptz,
  status      text not null default 'open',
  completed_at timestamptz,
  completed_by uuid references auth.users (id) on delete set null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),

  constraint tasks_title_not_blank check (char_length(btrim(title)) between 1 and 120),
  constraint tasks_status_valid check (status in ('open', 'done'))
);

create index if not exists tasks_assigned_idx on tasks (assigned_to, status, due_at);

alter table tasks enable row level security;

-- ── RLS: business read for members; writes go through the server actions ────
-- The console and staff surfaces use the service client after a permission check, so
-- RLS here is defence in depth. A member may read their own business's rows; a staff
-- member reads their own assigned tasks even outside a management role.

drop policy if exists shifts_business_read on shifts;
create policy shifts_business_read on shifts
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists checklists_business_read on checklists;
create policy checklists_business_read on checklists
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists checklist_items_business_read on checklist_items;
create policy checklist_items_business_read on checklist_items
  for select to authenticated
  using (exists (
    select 1 from checklists c
    where c.id = checklist_items.checklist_id and has_business_access(c.business_id)
  ));

drop policy if exists checklist_completions_business_read on checklist_completions;
create policy checklist_completions_business_read on checklist_completions
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists tasks_self_or_business_read on tasks;
create policy tasks_self_or_business_read on tasks
  for select to authenticated
  using (assigned_to = auth.uid() or has_business_access(business_id));
