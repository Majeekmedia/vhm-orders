-- ============================================================================
-- M6 · Status token, push subscriptions, realtime publication
-- ============================================================================
-- FR-063 needs a customer order status page that works without an account and cannot
-- be enumerated. The public `reference` (ORD-YYMMDD-NNNNN) is short, sequential and
-- therefore guessable, so possession of it cannot be the only authorisation. This
-- adds a second, unguessable `status_token` — a 128-bit random hex string carried in
-- the status URL — so the page authorises on possession of the token AND the tenant.
-- (Matching design.md: "the status page is public by unguessable reference".)
--
-- FR-039/FR-064: `push_subscriptions` stores a browser's Web Push subscription
-- (endpoint + keys) for one staff member or one customer order. Delivery is
-- best-effort; the status page and polling boards are authoritative.
--
-- FR-038: realtime needs the tables in the `supabase_realtime` publication. RLS on
-- these tables already limits who may read; adding them to the publication simply
-- lets a permitted subscriber receive change events.
-- ============================================================================

-- ── FR-063: unguessable status token ───────────────────────────────────────
alter table orders
  add column if not exists status_token text;

-- Backfill existing rows with a fresh random token so the column can be relied on.
update orders
  set status_token = encode(extensions.gen_random_bytes(16), 'hex')
  where status_token is null;

do $$ begin
  alter table orders
    add constraint orders_status_token_shape check (
      status_token is null or status_token ~ '^[0-9a-f]{32}$'
    );
exception when duplicate_object then null; end $$;

create unique index if not exists orders_status_token_key
  on orders (status_token)
  where status_token is not null;

comment on column orders.status_token is
  'Unguessable 128-bit token for the customer order status page (FR-063). Carried in the URL; not the sequential reference.';

-- ── FR-039 / FR-064: Web Push subscriptions ────────────────────────────────
create table if not exists push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid references businesses (id) on delete cascade,
  -- Exactly one of user_id (staff) or order_id (customer status page) is set.
  user_id      uuid references auth.users (id) on delete cascade,
  order_id     uuid references orders (id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth         text not null,
  -- What the subscription wants to be told about: 'staff_station' or 'customer_ready'.
  audience     text not null,
  created_at   timestamptz not null default now(),

  constraint push_subscriptions_owner check (
    (user_id is not null and order_id is null) or
    (user_id is null and order_id is not null)
  ),
  constraint push_subscriptions_audience check (audience in ('staff_station', 'customer_ready'))
);

create index if not exists push_subscriptions_business_idx on push_subscriptions (business_id);
create index if not exists push_subscriptions_order_idx on push_subscriptions (order_id);

comment on table push_subscriptions is
  'Web Push subscriptions for staff alerts (FR-039) and customer "order ready" (FR-064). Best-effort delivery.';

alter table push_subscriptions enable row level security;

-- A staff member may read/delete their own; the service role does all inserts after a
-- server-side check, so no client insert policy is needed.
drop policy if exists push_subscriptions_own_read on push_subscriptions;
create policy push_subscriptions_own_read on push_subscriptions
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists push_subscriptions_own_delete on push_subscriptions;
create policy push_subscriptions_own_delete on push_subscriptions
  for delete to authenticated
  using (user_id = auth.uid());

-- ── FR-038: realtime publication ───────────────────────────────────────────
-- RLS still applies to realtime: a subscriber only receives rows they may read. The
-- publication simply makes change events available for these tables.
do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table orders;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_status_events'
  ) then
    alter publication supabase_realtime add table order_status_events;
  end if;
exception when others then
  -- The publication may not exist in a bare local database; the app has a polling
  -- fallback (FR-040) that does not depend on realtime being wired.
  null;
end $$;
