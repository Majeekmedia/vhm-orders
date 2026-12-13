-- ============================================================================
-- M5 · FR-025 — persist the platform service fee on the order
-- ============================================================================
-- `buildOrderBreakdown` has always computed a service fee, but the `orders` table had no
-- column for it. That meant the fee could be included in `total_kobo` while being
-- invisible and unreconstructable later — the worst of both worlds: the customer pays it,
-- and neither the receipt nor the payout reconciliation can say what it was.
--
-- FR-025 is explicit that the service fee is **a visible separate line, never folded
-- silently into the prices**. A column is what makes that true after the fact: an order
-- row must explain its own total without re-running today's fee schedule.
--
-- ## Why the constraint matters
--
-- A platform fee that exceeds the order total would mean the customer pays more in fees
-- than the goods cost. That is almost certainly a configuration error (a ₦50 fee on a
-- ₦40 item), and catching it in the database stops it reaching a bill.
-- ============================================================================

alter table orders
  add column if not exists service_fee_kobo bigint not null default 0;

do $$ begin
  alter table orders
    add constraint orders_service_fee_non_negative check (service_fee_kobo >= 0);
exception when duplicate_object then null; end $$;

do $$ begin
  /*
   * The fee may not exceed the goods value. It is a fee on a transaction, not a
   * replacement for one — a service fee larger than the food ordered is a misconfiguration
   * and must be visible at the point it is written, not discovered by a customer.
   */
  alter table orders
    add constraint orders_service_fee_within_subtotal check (
      service_fee_kobo <= subtotal_kobo
    );
exception when duplicate_object then null; end $$;

comment on column orders.service_fee_kobo is
  'Flat platform fee charged to the payer. Never commissionable, never folded into item prices (FR-025).';

-- ── Reconcile existing rows ───────────────────────────────────────────────
-- Orders created before this column existed had no fee charged. Setting them to 0 keeps
-- them internally consistent: their `total_kobo` did not include a fee, so recording one
-- now would make the row describe a payment that never happened.

update orders
set service_fee_kobo = 0
where service_fee_kobo is null;
