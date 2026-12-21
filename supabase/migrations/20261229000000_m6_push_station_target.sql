-- ============================================================================
-- M6 · Push targeting (FR-039 staff station alerts, FR-064 customer "ready")
-- ============================================================================
-- FR-039: "Staff may enable web push for their assigned station; a new ticket sends a
-- push with audible alert where supported". The original `push_subscriptions` row held
-- only the browser endpoint, so there was no way to decide WHICH device a station
-- should notify. `station_id` adds that: NULL means "every station in the business"
-- (a manager or a floating waiter), a set id means "only that station's tickets".
--
-- The staff subscription also needs a business to scope by. The staff subscribe route
-- now writes `business_id` from the console context, and the sender filters on it so a
-- device never receives another tenant's tickets.
--
-- `last_attempt_at` / `last_success_at` / `last_error` record what the best-effort
-- sender did. Push is not guaranteed (FR-064), so the only honest operational signal
-- that a device has gone quiet is the last outcome written back here.
--
-- Additive only: nullable columns and an index. No existing row is modified.
-- ============================================================================

alter table push_subscriptions
  add column if not exists station_id uuid references stations (id) on delete set null,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists last_success_at timestamptz,
  add column if not exists last_error text;

-- Only a staff subscription may be tied to a station; a customer subscription is
-- always about one order.
do $$ begin
  alter table push_subscriptions
    add constraint push_subscriptions_station_is_staff check (
      station_id is null or audience = 'staff_station'
    );
exception when duplicate_object then null; end $$;

create index if not exists push_subscriptions_staff_target_idx
  on push_subscriptions (business_id, station_id)
  where audience = 'staff_station';

create index if not exists push_subscriptions_customer_order_idx
  on push_subscriptions (order_id)
  where audience = 'customer_ready';

comment on column push_subscriptions.station_id is
  'FR-039: for a staff subscription, the station it alerts for. NULL = all stations in the business.';
comment on column push_subscriptions.last_attempt_at is
  'When the sender last tried to notify this subscription (best-effort delivery, FR-039/FR-064).';
comment on column push_subscriptions.last_success_at is
  'When the push service last accepted a notification for this subscription.';
comment on column push_subscriptions.last_error is
  'A short code for the last failed delivery (e.g. http_500, ECONNREFUSED), or NULL after a success.';
