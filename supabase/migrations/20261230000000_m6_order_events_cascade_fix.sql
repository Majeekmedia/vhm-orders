-- ============================================================================
-- M6 · Fix: append-only must not block deleting an order's own history
-- ============================================================================
-- `order_status_events_is_append_only()` (20261214000000_m5_ordering.sql) refuses a
-- DELETE while the owning BUSINESS exists. That was meant to stop tampering, but it has
-- an unintended consequence the m3 fix already documented for `stock_adjustments`:
-- `orders` -> `order_status_events` is ON DELETE CASCADE, so deleting an order tries to
-- cascade into its own history and is refused. The order can then never be deleted,
-- and a test's `afterAll` that deletes its order silently fails (the error was not
-- checked). Found by the Playwright E2E run on 2026-12-21: its cleanup left ORD-261221-00099
-- behind.
--
-- The rule, stated precisely (same shape as 20261213100000_m3_append_only_cascade_fix):
--
--   * An UPDATE is always refused. History is written once.
--   * A DELETE is refused while the owning ORDER still exists. That is the tampering
--     case: removing an inconvenient event line from a live order.
--   * A DELETE is ALLOWED once the owning order is gone. That is the cascade case:
--     erasing an order (or its tenant) takes its history with it, and history for an
--     order that no longer exists would be orphaned rows referring to nothing.
--
-- Ordering note (same as m3): with `on delete cascade`, Postgres deletes the parent
-- row first and then fires the cascade. So when this trigger runs for the child, the
-- order row is already absent — which is exactly the condition tested here.
--
-- Additive only: replaces one trigger function; no row is modified.
-- ============================================================================

create or replace function order_status_events_is_append_only()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    -- Refuse only while the order still exists (direct tampering). A cascade from
    -- deleting the order is allowed — the parent row is already gone.
    if exists (select 1 from orders o where o.id = old.order_id) then
      raise exception 'order_status_events is append-only'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  raise exception 'order_status_events is append-only'
    using errcode = 'restrict_violation';
end;
$$;

comment on function order_status_events_is_append_only() is
  'Refuses UPDATE always. Refuses DELETE while the owning order exists; permits it when the order is deleted (cascade).';
