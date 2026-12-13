-- ============================================================================
-- M5 · Ordering — service sessions, orders, line snapshots, station tickets
-- ============================================================================
-- Requirements: FR-015 to FR-026, FR-037
--
-- ## The three ideas that shape this schema
--
-- 1. **A snapshot, not a reference.** `order_items` stores the name, unit price and the
--    chosen variant/modifier names as they were *at the moment of ordering*. A menu
--    price change tomorrow must not alter yesterday's bill, and an item deleted next
--    month must not turn an old receipt into a blank line. `menu_items.name` is a
--    convenience join, never the record of what was sold.
--
-- 2. **Two independent status tracks.** `fulfilment_status` (new → accepted → preparing
--    → ready → served → completed) and `payment_status` (unpaid → paid) move
--    separately. A cash order is served before it is paid; an online order is paid
--    before it is accepted. Collapsing them into one enum is the classic modelling
--    mistake here, and it cannot express either case.
--
-- 3. **Money is recomputed server-side, always.** Every *_kobo column on `orders` is
--    written by the server from the catalogue at the moment of creation. Nothing on the
--    request contributes a price (FR-014).
--
-- ## Why a unique open session per service point
--
-- FR-017 lets a guest either join the table's session or order separately. Both need a
-- session. Two open sessions on one table would let two parties both be "the current
-- order", and the kitchen would see interleaved tickets with no way to attribute them.
-- A partial unique index makes that state impossible rather than discouraged.
-- ============================================================================

-- ── Enums ─────────────────────────────────────────────────────────────────

do $$ begin
  create type order_channel as enum ('customer_qr', 'customer_link', 'staff');
exception when duplicate_object then null; end $$;

do $$ begin
  create type fulfilment_status as enum (
    'new', 'accepted', 'preparing', 'ready', 'served', 'completed', 'rejected', 'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_status as enum (
    'unpaid', 'pending_payment', 'paid', 'partially_refunded', 'refunded'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_method as enum ('online', 'cash');
exception when duplicate_object then null; end $$;

do $$ begin
  create type session_status as enum ('open', 'closed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type ticket_status as enum ('queued', 'accepted', 'preparing', 'ready', 'served', 'cancelled');
exception when duplicate_object then null; end $$;

-- ── Service point activation ──────────────────────────────────────────────
-- `service_points` already has `status` (inactive|active). FR-016 says a point is
-- inactive until staff activate it, so these two columns let a QR be printed once and
-- switched on each shift without regenerating it.

alter table service_points
  add column if not exists activated_at timestamptz,
  add column if not exists activated_by uuid references auth.users (id) on delete set null;

comment on column service_points.status is
  'inactive until staff activate it for a shift. Scanning an inactive point refuses to start a session (FR-016).';

-- ── Customers ─────────────────────────────────────────────────────────────
-- Optional. A guest may order without giving a name; a phone number enables loyalty and
-- receipts later. Keyed by business so the same phone at two businesses is two records.

create table if not exists customers (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  name        text not null default '',
  phone       text,
  email       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint customers_contact_len check (char_length(name) <= 120)
);

create index if not exists customers_business_phone_idx
  on customers (business_id, phone)
  where phone is not null;

alter table customers enable row level security;

drop policy if exists customers_member_read on customers;
create policy customers_member_read on customers
  for select to authenticated
  using (has_business_access(business_id));

-- ── Order sessions ────────────────────────────────────────────────────────

create table if not exists order_sessions (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references businesses (id) on delete cascade,
  venue_id      uuid not null references venues (id) on delete cascade,
  service_point_id uuid not null references service_points (id) on delete cascade,
  status        session_status not null default 'open',
  opened_by     uuid references auth.users (id) on delete set null,
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  last_activity_at timestamptz not null default now(),
  -- Set when the session has been idle long enough to warrant attention. Nullable
  -- because "no reason" is the normal state.
  attention_reason text,

  constraint order_sessions_closed_consistent check (
    (status = 'closed' and closed_at is not null)
    or (status = 'open' and closed_at is null)
  )
);

/*
 * One open session per service point. This is the constraint that makes "joined or
 * separate ordering" coherent: joining finds this row, ordering separately means the
 * staff close this one and open another. Two open sessions on a table would let the
 * kitchen receive interleaved tickets it cannot attribute.
 */
create unique index if not exists order_sessions_one_open_per_point
  on order_sessions (service_point_id)
  where status = 'open';

create index if not exists order_sessions_business_idx
  on order_sessions (business_id, opened_at desc);
create index if not exists order_sessions_stale_idx
  on order_sessions (last_activity_at)
  where status = 'open';

alter table order_sessions enable row level security;

drop policy if exists order_sessions_member_read on order_sessions;
create policy order_sessions_member_read on order_sessions
  for select to authenticated
  using (has_business_access(business_id));

-- ── Orders ────────────────────────────────────────────────────────────────

create sequence if not exists order_reference_seq;

create table if not exists orders (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references businesses (id) on delete cascade,
  venue_id        uuid references venues (id) on delete set null,
  service_point_id uuid references service_points (id) on delete set null,
  order_session_id uuid references order_sessions (id) on delete set null,

  -- Human-facing reference, quoted on the phone. Sequence-based so it is short and
  -- sortable; prefixed so it cannot be mistaken for an order id.
  reference       text not null default ('ORD-' || to_char(now(), 'YYMMDD') || '-' ||
                    lpad(nextval('order_reference_seq')::text, 5, '0')),

  channel         order_channel not null,
  fulfilment_status fulfilment_status not null default 'new',
  payment_status  payment_status not null default 'unpaid',
  payment_method  payment_method,

  customer_id     uuid references customers (id) on delete set null,
  customer_name   text not null default '',
  customer_phone  text,

  -- All money in kobo, all computed server-side (FR-014).
  subtotal_kobo        bigint not null default 0,
  discount_kobo        bigint not null default 0,
  tax_kobo             bigint not null default 0,
  service_charge_kobo  bigint not null default 0,
  total_kobo           bigint not null default 0,
  commissionable_kobo  bigint not null default 0,

  notes           text not null default '',
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  -- Idempotency: a double-tap on "place order" must create one order, not two. The
  -- client sends a key; the unique index makes the second attempt a no-op to be looked
  -- up rather than a duplicate (FR-025).
  idempotency_key text,

  constraint orders_reference_unique unique (reference),
  constraint orders_money_non_negative check (
    subtotal_kobo >= 0 and discount_kobo >= 0 and tax_kobo >= 0
    and service_charge_kobo >= 0 and total_kobo >= 0 and commissionable_kobo >= 0
  ),
  constraint orders_discount_within_subtotal check (discount_kobo <= subtotal_kobo),
  -- A cash order has no payment method until it is recorded; an online order needs one.
  constraint orders_payment_method_matches_track check (
    (payment_status = 'unpaid' and payment_method is null)
    or (payment_status <> 'unpaid' and payment_method is not null)
  ),
  constraint orders_notes_len check (char_length(notes) <= 1000),
  constraint orders_customer_name_len check (char_length(customer_name) <= 120)
);

-- Nullable idempotency key: only enforced when supplied, so staff orders without one
-- are still allowed.
create unique index if not exists orders_idempotency_key
  on orders (idempotency_key)
  where idempotency_key is not null;

create index if not exists orders_business_created_idx
  on orders (business_id, created_at desc);
-- Supports the staff board: "everything not yet finished, oldest first".
create index if not exists orders_open_board_idx
  on orders (business_id, created_at)
  where fulfilment_status in ('new', 'accepted', 'preparing', 'ready');
create index if not exists orders_session_idx
  on orders (order_session_id)
  where order_session_id is not null;
create index if not exists orders_service_point_idx
  on orders (service_point_id);

drop trigger if exists orders_set_updated_at on orders;
create trigger orders_set_updated_at
  before update on orders
  for each row execute function set_updated_at();

alter table orders enable row level security;

drop policy if exists orders_member_read on orders;
create policy orders_member_read on orders
  for select to authenticated
  using (has_business_access(business_id));

-- ── Order items (the snapshot) ────────────────────────────────────────────

create table if not exists order_items (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references orders (id) on delete cascade,
  business_id     uuid not null references businesses (id) on delete cascade,

  -- The live item, when it still exists. `on delete set null` because deleting a menu
  -- item must not delete the history of what was sold.
  item_id         uuid references menu_items (id) on delete set null,

  -- The snapshot. These columns are the record; the join is a convenience.
  name_snapshot        text not null,
  unit_price_kobo      bigint not null,
  qty                  integer not null,
  line_total_kobo      bigint not null,
  variant_snapshot     jsonb,
  modifiers_snapshot   jsonb not null default '[]'::jsonb,
  station_id           uuid references stations (id) on delete set null,
  station_name_snapshot text not null default '',
  notes                text not null default '',

  created_at      timestamptz not null default now(),

  constraint order_items_qty_positive check (qty between 1 and 99),
  constraint order_items_unit_price_non_negative check (unit_price_kobo >= 0),
  -- The line total must equal unit × qty. A mismatch is a pricing bug, and catching it
  -- in the database means it cannot reach a customer's bill.
  constraint order_items_total_matches check (line_total_kobo = unit_price_kobo * qty),
  constraint order_items_name_len check (char_length(name_snapshot) <= 120),
  constraint order_items_notes_len check (char_length(notes) <= 500)
);

create index if not exists order_items_order_idx on order_items (order_id);
create index if not exists order_items_business_idx on order_items (business_id);

alter table order_items enable row level security;

drop policy if exists order_items_member_read on order_items;
create policy order_items_member_read on order_items
  for select to authenticated
  using (has_business_access(business_id));

-- ── Station tickets (FR-037) ──────────────────────────────────────────────
-- One ticket per station per order. The bar sees the beers, the kitchen sees the
-- burger, and neither sees the other's items.

create table if not exists order_tickets (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references orders (id) on delete cascade,
  business_id  uuid not null references businesses (id) on delete cascade,
  station_id   uuid references stations (id) on delete set null,
  station_name text not null default '',
  status       ticket_status not null default 'queued',
  accepted_by  uuid references auth.users (id) on delete set null,
  accepted_at  timestamptz,
  ready_at     timestamptz,
  served_at    timestamptz,
  created_at   timestamptz not null default now(),

  -- One ticket per station per order. Two would mean the station sees the order twice.
  constraint order_tickets_one_per_station unique (order_id, station_id)
);

create index if not exists order_tickets_board_idx
  on order_tickets (business_id, station_id, created_at)
  where status in ('queued', 'accepted', 'preparing', 'ready');

alter table order_tickets enable row level security;

drop policy if exists order_tickets_member_read on order_tickets;
create policy order_tickets_member_read on order_tickets
  for select to authenticated
  using (has_business_access(business_id));

-- ── Status events (audit of every transition) ─────────────────────────────

do $$ begin
  create type status_track as enum ('fulfilment', 'payment');
exception when duplicate_object then null; end $$;

create table if not exists order_status_events (
  id          bigserial primary key,
  order_id    uuid not null references orders (id) on delete cascade,
  business_id uuid not null references businesses (id) on delete cascade,
  track       status_track not null,
  from_status text not null,
  to_status   text not null,
  actor_id    uuid references auth.users (id) on delete set null,
  reason      text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists order_status_events_order_idx
  on order_status_events (order_id, created_at);

alter table order_status_events enable row level security;

drop policy if exists order_status_events_member_read on order_status_events;
create policy order_status_events_member_read on order_status_events
  for select to authenticated
  using (has_business_access(business_id));

-- Append-only, same rule as the ledger: a status history that can be rewritten is not
-- a history. DELETE is allowed only during a tenant cascade, as established in
-- 20261213100000_m3_append_only_cascade_fix.sql.
create or replace function order_status_events_is_append_only()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from businesses b where b.id = old.business_id) then
      raise exception 'order_status_events is append-only'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  raise exception 'order_status_events is append-only'
    using errcode = 'restrict_violation';
end;
$$;

drop trigger if exists order_status_events_no_change on order_status_events;
create trigger order_status_events_no_change
  before update or delete on order_status_events
  for each row execute function order_status_events_is_append_only();

-- ── Cross-tenant integrity ────────────────────────────────────────────────
-- An order line must not belong to a business different from its order. Without this,
-- a bug could attach a line from business A to an order in business B, and every policy
-- check afterwards would compare against the order's business and correctly allow it.

create or replace function order_items_check_same_business()
returns trigger
language plpgsql
as $$
declare
  order_business uuid;
begin
  select business_id into order_business from orders where id = new.order_id;

  if order_business is null then
    raise exception 'order % does not exist', new.order_id
      using errcode = 'foreign_key_violation';
  end if;

  if order_business <> new.business_id then
    raise exception 'order item belongs to a different business than its order'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists order_items_check_same_business_trg on order_items;
create trigger order_items_check_same_business_trg
  before insert or update of order_id, business_id on order_items
  for each row execute function order_items_check_same_business();

create or replace function order_tickets_check_same_business()
returns trigger
language plpgsql
as $$
declare
  order_business uuid;
begin
  select business_id into order_business from orders where id = new.order_id;

  if order_business is null or order_business <> new.business_id then
    raise exception 'ticket belongs to a different business than its order'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists order_tickets_check_same_business_trg on order_tickets;
create trigger order_tickets_check_same_business_trg
  before insert or update of order_id, business_id on order_tickets
  for each row execute function order_tickets_check_same_business();

-- ── Session activity ──────────────────────────────────────────────────────
-- Keeping `last_activity_at` current is what makes idle auto-close possible (FR-019).
-- A trigger rather than application code, because every write path must update it and
-- one that forgets would make a busy table look idle.

create or replace function orders_touch_session()
returns trigger
language plpgsql
as $$
begin
  if new.order_session_id is not null then
    update order_sessions
    set last_activity_at = now()
    where id = new.order_session_id;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_touch_session_trg on orders;
create trigger orders_touch_session_trg
  after insert on orders
  for each row execute function orders_touch_session();
