-- ============================================================================
-- M3 · Catalogue — categories, items, variants, modifiers, per-venue pricing, stock
-- ============================================================================
-- Requirements: FR-010 to FR-014, FR-048 to FR-050
--
-- Design notes that are not obvious from the DDL:
--
-- 1. **Stations are a table, not a text column.**
--    FR-010 says an item carries a preparation station and FR-037 says orders split
--    into tickets by station. If station were free text, `Bar` and `bar ` would
--    produce two boards in M6, each showing half the drinks, and nobody would notice
--    until service. A per-business table makes that impossible.
--
-- 2. **Prices are BIGINT kobo.** Never numeric, never float. `base_price_kobo` is
--    the business-wide price; `venue_items.price_override_kobo` is the exception.
--    A NULL override means "use the business price", not "free" — the distinction
--    matters, and a default of 0 would silently give away food at a venue.
--
-- 3. **Variants are a flat list on an item.** FR-011 says one variant group with
--    exactly one required selection (Full/Half). So variants hang off the item and
--    at most one can be `is_default`. That is a partial unique index, not a check,
--    because a check cannot see sibling rows.
--
-- 4. **Modifier groups are library objects.** FR-012 requires one group attachable
--    to many items, and editing it updates every attached item. That is only true
--    if items reference the group rather than copying its options — so there is a
--    join table and no denormalised copy.
--
-- 5. **Stock is tracked on the item, not the variant.** Stock per variant would let
--    one item's "Full" sell out while "Half" stays available, which is not how a
--    kitchen works: the ingredient is shared.
--
-- 6. **Cross-tenant integrity is a trigger, not a convention.** `venue_items` joins
--    two tables that each carry a business_id. Without a trigger, a bug could attach
--    a venue from business A to an item from business B, and every downstream policy
--    check would then correctly allow access to the wrong tenant's data.
-- ============================================================================

-- ── Enums ─────────────────────────────────────────────────────────────────

do $$ begin
  create type menu_status as enum ('active', 'hidden', 'archived');
exception when duplicate_object then null; end $$;

-- ── Stations ──────────────────────────────────────────────────────────────
-- Defaults (Bar, Kitchen, Hotel Kitchen) are seeded lazily by the console the first
-- time a business opens its menu, so provisioning does not need to know about them.

create table if not exists stations (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  name        text not null,
  slug        text not null,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint stations_name_not_blank check (char_length(btrim(name)) between 1 and 60),
  constraint stations_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

create unique index if not exists stations_business_slug_key on stations (business_id, slug);
create index if not exists stations_business_idx on stations (business_id, sort_order);

drop trigger if exists stations_set_updated_at on stations;
create trigger stations_set_updated_at
  before update on stations
  for each row execute function set_updated_at();

-- ── Categories ────────────────────────────────────────────────────────────

create table if not exists menu_categories (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references businesses (id) on delete cascade,
  name                text not null,
  description         text not null default '',
  sort_order          integer not null default 0,
  status              menu_status not null default 'active',
  -- A category can name its station so new items inherit it. Optional: an item may
  -- override, because a bar menu can contain a single item the kitchen makes.
  default_station_id  uuid references stations (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint menu_categories_name_not_blank check (char_length(btrim(name)) between 1 and 80),
  constraint menu_categories_description_len check (char_length(description) <= 500)
);

create index if not exists menu_categories_business_idx
  on menu_categories (business_id, sort_order);

drop trigger if exists menu_categories_set_updated_at on menu_categories;
create trigger menu_categories_set_updated_at
  before update on menu_categories
  for each row execute function set_updated_at();

-- ── Items ─────────────────────────────────────────────────────────────────

create table if not exists menu_items (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references businesses (id) on delete cascade,
  category_id         uuid not null references menu_categories (id) on delete restrict,
  name                text not null,
  description         text not null default '',
  base_price_kobo     bigint not null,
  station_id          uuid references stations (id) on delete set null,
  image_url           text,
  status              menu_status not null default 'active',
  sort_order          integer not null default 0,

  -- Stock (FR-048 to FR-050). When `is_stock_tracked` is false, `stock_qty` is
  -- meaningless and must stay 0 so nothing reads a stale number as a real quantity.
  is_stock_tracked    boolean not null default false,
  stock_qty           integer not null default 0,
  low_stock_threshold integer not null default 0,
  -- Set when the threshold is crossed so one crossing raises one alert, not one per
  -- read. Cleared when stock is replenished above the threshold.
  low_stock_alerted_at timestamptz,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint menu_items_name_not_blank check (char_length(btrim(name)) between 1 and 120),
  constraint menu_items_description_len check (char_length(description) <= 1000),
  constraint menu_items_price_non_negative check (base_price_kobo >= 0),
  -- An item priced above ₦10,000,000 is almost certainly a typo in kobo vs naira.
  -- Catching it here is cheaper than discovering it on a customer's bill.
  constraint menu_items_price_sane check (base_price_kobo <= 1000000000),
  constraint menu_items_stock_non_negative check (stock_qty >= 0),
  constraint menu_items_threshold_non_negative check (low_stock_threshold >= 0),
  constraint menu_items_untracked_stock_zero check (
    is_stock_tracked or stock_qty = 0
  )
);

create index if not exists menu_items_business_idx on menu_items (business_id, sort_order);
create index if not exists menu_items_category_idx on menu_items (category_id, sort_order);
-- Supports "what is low on stock" without scanning every item.
create index if not exists menu_items_low_stock_idx
  on menu_items (business_id)
  where is_stock_tracked;

drop trigger if exists menu_items_set_updated_at on menu_items;
create trigger menu_items_set_updated_at
  before update on menu_items
  for each row execute function set_updated_at();

-- ── Variants (FR-011) ─────────────────────────────────────────────────────
-- A price *delta*, not an absolute price: "Full +₦700" survives a base price change,
-- an absolute price does not.

create table if not exists menu_variants (
  id                uuid primary key default gen_random_uuid(),
  item_id           uuid not null references menu_items (id) on delete cascade,
  name              text not null,
  price_delta_kobo  bigint not null default 0,
  is_default        boolean not null default false,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),

  constraint menu_variants_name_not_blank check (char_length(btrim(name)) between 1 and 60)
);

create index if not exists menu_variants_item_idx on menu_variants (item_id, sort_order);

-- At most one default variant per item. A check constraint cannot see sibling rows,
-- so this has to be a partial unique index.
create unique index if not exists menu_variants_one_default
  on menu_variants (item_id)
  where is_default;

-- ── Modifier groups (FR-012) ──────────────────────────────────────────────

create table if not exists modifier_groups (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  name        text not null,
  min_select  integer not null default 0,
  max_select  integer not null default 0,
  is_required boolean not null default false,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint modifier_groups_name_not_blank check (char_length(btrim(name)) between 1 and 80),
  constraint modifier_groups_min_non_negative check (min_select >= 0),
  -- max_select = 0 means "no upper limit". Any other value must be >= min_select,
  -- otherwise the group is unsatisfiable and the item can never be ordered.
  constraint modifier_groups_max_valid check (max_select = 0 or max_select >= min_select),
  -- A required group that allows zero selections can never be satisfied.
  constraint modifier_groups_required_needs_min check (not is_required or min_select >= 1)
);

create index if not exists modifier_groups_business_idx
  on modifier_groups (business_id, sort_order);

drop trigger if exists modifier_groups_set_updated_at on modifier_groups;
create trigger modifier_groups_set_updated_at
  before update on modifier_groups
  for each row execute function set_updated_at();

create table if not exists modifiers (
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid not null references modifier_groups (id) on delete cascade,
  name             text not null,
  price_delta_kobo bigint not null default 0,
  sort_order       integer not null default 0,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),

  constraint modifiers_name_not_blank check (char_length(btrim(name)) between 1 and 80)
);

create index if not exists modifiers_group_idx on modifiers (group_id, sort_order);

-- Attach a group to an item. No copied options: editing the group updates every
-- attached item, which is exactly what FR-012 requires.
create table if not exists item_modifier_groups (
  item_id  uuid not null references menu_items (id) on delete cascade,
  group_id uuid not null references modifier_groups (id) on delete cascade,
  primary key (item_id, group_id)
);

create index if not exists item_modifier_groups_group_idx
  on item_modifier_groups (group_id);

-- ── Per-venue availability and price (FR-013) ─────────────────────────────
-- A row here means "this item is offered at this venue". Absence of a row means
-- "offered at the business price everywhere" — which keeps the table small and means
-- adding a venue does not require backfilling every item.
--
-- An explicit row with is_available = false is how an item is *excluded* from one
-- venue, which is the case FR-013's acceptance criterion tests.

create table if not exists venue_items (
  venue_id            uuid not null references venues (id) on delete cascade,
  item_id             uuid not null references menu_items (id) on delete cascade,
  is_available        boolean not null default true,
  price_override_kobo bigint,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  primary key (venue_id, item_id),

  constraint venue_items_override_non_negative check (
    price_override_kobo is null or price_override_kobo >= 0
  )
);

create index if not exists venue_items_item_idx on venue_items (item_id);

drop trigger if exists venue_items_set_updated_at on venue_items;
create trigger venue_items_set_updated_at
  before update on venue_items
  for each row execute function set_updated_at();

-- ── Stock adjustments (FR-049) ────────────────────────────────────────────
-- Append-only, like the ledger. Stock history that can be edited is not history, and
-- FR-049 requires the audit trail to show actor, delta and reason.

create table if not exists stock_adjustments (
  id          bigserial primary key,
  business_id uuid not null references businesses (id) on delete cascade,
  item_id     uuid not null references menu_items (id) on delete cascade,
  delta       integer not null,
  reason      text not null,
  note        text not null default '',
  actor_id    uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),

  constraint stock_adjustments_delta_non_zero check (delta <> 0),
  constraint stock_adjustments_reason_valid check (
    reason in ('delivery', 'wastage', 'count_correction', 'sale', 'reversal')
  ),
  constraint stock_adjustments_note_len check (char_length(note) <= 500)
);

create index if not exists stock_adjustments_item_idx
  on stock_adjustments (item_id, created_at desc);
create index if not exists stock_adjustments_business_idx
  on stock_adjustments (business_id, created_at desc);

create or replace function stock_adjustments_is_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'stock_adjustments is append-only; record a correcting entry instead';
end;
$$;

drop trigger if exists stock_adjustments_no_update on stock_adjustments;
create trigger stock_adjustments_no_update
  before update or delete on stock_adjustments
  for each row execute function stock_adjustments_is_append_only();

-- ── Cross-tenant integrity triggers ───────────────────────────────────────
-- Every one of these prevents a write that would make two tenant-owned rows disagree
-- about who owns them. Each is a bug that no policy check downstream could catch,
-- because the policy would compare against the *wrong* business and correctly allow.

-- An item's category must belong to the same business as the item.
create or replace function menu_items_check_category()
returns trigger
language plpgsql
as $$
declare
  category_business uuid;
  station_business uuid;
begin
  select business_id into category_business
  from menu_categories where id = new.category_id;

  if category_business is null then
    raise exception 'category % does not exist', new.category_id
      using errcode = 'foreign_key_violation';
  end if;

  if category_business <> new.business_id then
    raise exception 'category % belongs to a different business', new.category_id
      using errcode = 'check_violation';
  end if;

  if new.station_id is not null then
    select business_id into station_business
    from stations where id = new.station_id;

    if station_business is distinct from new.business_id then
      raise exception 'station % belongs to a different business', new.station_id
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists menu_items_check_category_trg on menu_items;
create trigger menu_items_check_category_trg
  before insert or update of category_id, station_id, business_id on menu_items
  for each row execute function menu_items_check_category();

-- A category's default station must belong to the same business.
create or replace function menu_categories_check_station()
returns trigger
language plpgsql
as $$
declare
  station_business uuid;
begin
  if new.default_station_id is null then
    return new;
  end if;

  select business_id into station_business
  from stations where id = new.default_station_id;

  if station_business is distinct from new.business_id then
    raise exception 'station % belongs to a different business', new.default_station_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists menu_categories_check_station_trg on menu_categories;
create trigger menu_categories_check_station_trg
  before insert or update of default_station_id, business_id on menu_categories
  for each row execute function menu_categories_check_station();

-- venue_items joins venues and menu_items, each of which carries a business_id.
-- This is the highest-risk join in the catalogue: a cross-tenant row here would let
-- a venue in one business sell another business's item at another business's price.
create or replace function venue_items_check_same_business()
returns trigger
language plpgsql
as $$
declare
  venue_business uuid;
  item_business uuid;
begin
  select business_id into venue_business from venues where id = new.venue_id;
  select business_id into item_business from menu_items where id = new.item_id;

  if venue_business is null then
    raise exception 'venue % does not exist', new.venue_id
      using errcode = 'foreign_key_violation';
  end if;

  if item_business is null then
    raise exception 'item % does not exist', new.item_id
      using errcode = 'foreign_key_violation';
  end if;

  if venue_business <> item_business then
    raise exception 'venue and item belong to different businesses'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists venue_items_check_same_business_trg on venue_items;
create trigger venue_items_check_same_business_trg
  before insert or update of venue_id, item_id on venue_items
  for each row execute function venue_items_check_same_business();

-- A shared modifier group may only be attached to an item in the same business.
create or replace function item_modifier_groups_check_same_business()
returns trigger
language plpgsql
as $$
declare
  item_business uuid;
  group_business uuid;
begin
  select business_id into item_business from menu_items where id = new.item_id;
  select business_id into group_business from modifier_groups where id = new.group_id;

  if item_business is null or group_business is null then
    raise exception 'item or modifier group does not exist'
      using errcode = 'foreign_key_violation';
  end if;

  if item_business <> group_business then
    raise exception 'modifier group belongs to a different business'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists item_modifier_groups_check_trg on item_modifier_groups;
create trigger item_modifier_groups_check_trg
  before insert or update on item_modifier_groups
  for each row execute function item_modifier_groups_check_same_business();

-- ── Row level security ────────────────────────────────────────────────────
-- Same shape as M2: a member of the business may read; writes go through the server
-- with the service client after `lib/policy.ts` has authorised them.

alter table stations            enable row level security;
alter table menu_categories     enable row level security;
alter table menu_items          enable row level security;
alter table menu_variants       enable row level security;
alter table modifier_groups     enable row level security;
alter table modifiers           enable row level security;
alter table item_modifier_groups enable row level security;
alter table venue_items         enable row level security;
alter table stock_adjustments   enable row level security;

drop policy if exists stations_member_read on stations;
create policy stations_member_read on stations
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists menu_categories_member_read on menu_categories;
create policy menu_categories_member_read on menu_categories
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists menu_items_member_read on menu_items;
create policy menu_items_member_read on menu_items
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists modifier_groups_member_read on modifier_groups;
create policy modifier_groups_member_read on modifier_groups
  for select to authenticated
  using (has_business_access(business_id));

-- These three have no business_id of their own, so the policy reaches through the
-- parent. Written with `exists` rather than a join so the planner can use the
-- parent's primary key index.
drop policy if exists menu_variants_member_read on menu_variants;
create policy menu_variants_member_read on menu_variants
  for select to authenticated
  using (
    exists (
      select 1 from menu_items i
      where i.id = menu_variants.item_id
        and has_business_access(i.business_id)
    )
  );

drop policy if exists modifiers_member_read on modifiers;
create policy modifiers_member_read on modifiers
  for select to authenticated
  using (
    exists (
      select 1 from modifier_groups g
      where g.id = modifiers.group_id
        and has_business_access(g.business_id)
    )
  );

drop policy if exists item_modifier_groups_member_read on item_modifier_groups;
create policy item_modifier_groups_member_read on item_modifier_groups
  for select to authenticated
  using (
    exists (
      select 1 from menu_items i
      where i.id = item_modifier_groups.item_id
        and has_business_access(i.business_id)
    )
  );

drop policy if exists venue_items_member_read on venue_items;
create policy venue_items_member_read on venue_items
  for select to authenticated
  using (
    exists (
      select 1 from menu_items i
      where i.id = venue_items.item_id
        and has_business_access(i.business_id)
    )
  );

drop policy if exists stock_adjustments_member_read on stock_adjustments;
create policy stock_adjustments_member_read on stock_adjustments
  for select to authenticated
  using (has_business_access(business_id));

-- ── Seeding default stations ──────────────────────────────────────────────
-- Called once per business by the console. Idempotent: a business that already has
-- stations gets none added, so renaming "Kitchen" to "Hot Line" is not undone.

create or replace function seed_default_stations(target_business uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer := 0;
begin
  if exists (select 1 from stations where business_id = target_business) then
    return 0;
  end if;

  insert into stations (business_id, name, slug, sort_order)
  values
    (target_business, 'Bar', 'bar', 0),
    (target_business, 'Kitchen', 'kitchen', 1),
    (target_business, 'Hotel Kitchen', 'hotel-kitchen', 2);

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

revoke all on function seed_default_stations(uuid) from public;
grant execute on function seed_default_stations(uuid) to authenticated, service_role;

comment on function seed_default_stations(uuid) is
  'Creates Bar / Kitchen / Hotel Kitchen once per business. Returns rows inserted.';
