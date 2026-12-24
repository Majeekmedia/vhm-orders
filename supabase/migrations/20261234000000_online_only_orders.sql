-- ============================================================================
-- Client decision 2026-12-22 — online-only orders: the kitchen only accepts paid orders
-- ============================================================================
-- The client's agreed flow:
--
--   customer scans QR -> sees menu -> (optionally asks table) -> picks items ->
--   checks out and pays via Paystack -> on payment approval the staff assigned to the
--   venue get the order, process, serve, and mark it completed.
--
-- There is no cash path any more:
--   * every order is created `pending_payment` with method `online`;
--   * the payment gate is ALWAYS on — `before_kitchen` is the only behaviour;
--   * the per-business `payment_timing` switch (`at_completion`) is retired.
--
-- This migration makes the DB trigger enforce "paid before accepted" unconditionally
-- (it previously consulted `businesses.payment_timing`), and forces every business to
-- `before_kitchen`. The `payment_timing` column is kept (cheap to leave; avoids a
-- destructive drop) but is no longer consulted by the gate.
-- ============================================================================

-- 1. Gate always applies: void the timing branch, require paid before accepted.
create or replace function orders_enforce_payment_before_kitchen()
returns trigger
language plpgsql
as $$
begin
  -- Only the transition into kitchen work is gated. Rejection and cancellation must
  -- stay available while unpaid — refusing an order is not fulfilment.
  if new.fulfilment_status = 'accepted' and old.fulfilment_status = 'new' then
    if new.payment_status <> 'paid' then
      raise exception
        'This order has not been paid. The kitchen accepts an order only after the online payment is confirmed.'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

comment on function orders_enforce_payment_before_kitchen() is
  'Client decision 2026-12-22: refuses new -> accepted while unpaid, always (online-only orders).';

-- 2. Retire the at_completion setting: every business is before_kitchen.
update businesses
  set payment_timing = 'before_kitchen'
  where payment_timing <> 'before_kitchen';

comment on column businesses.payment_timing is
  'Retired 2026-12-22: payment is always taken online before the kitchen accepts an order. Column kept, not consulted.';
