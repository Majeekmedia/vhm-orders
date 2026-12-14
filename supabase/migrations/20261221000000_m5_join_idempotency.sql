-- ============================================================================
-- M5 · FR-017 — a joined round cannot be added twice
-- ============================================================================
-- ## The hole this closes
--
-- An order's own double-submit is caught by `orders.idempotency_key`: the second request
-- finds the first order and returns it. But a *join* writes no new order — it appends
-- lines to an existing one. So the existing guard does not apply, and a guest who taps
-- "Add to my bill" twice, or whose phone retries after a slow response, would be charged
-- for the round twice.
--
-- That is the worst class of bug in this system: the customer pays, the kitchen cooks, and
-- both are wrong.
--
-- ## Why a column on the line rather than a new table
--
-- A batch is not an entity the business cares about — nobody lists "batches". It is only
-- needed for "have I seen this submission before?", which is a uniqueness question about
-- the lines themselves. One nullable column and a partial unique index answer it exactly,
-- with nothing extra to keep consistent.
--
-- The key is scoped by `order_id`, not globally: two different tables may coincidentally
-- submit the same key (both clients generate one per cart mount), and they must not
-- collide.
-- ============================================================================

alter table order_items
  add column if not exists idempotency_key text;

comment on column order_items.idempotency_key is
  'The submit that created this line. Unique per order, so a retried join cannot append the same round twice (FR-017).';

do $$ begin
  alter table order_items
    add constraint order_items_idempotency_key_shape check (
      idempotency_key is null or char_length(idempotency_key) between 1 and 120
    );
exception when duplicate_object then null; end $$;

/*
 * Partial and scoped to the order.
 *
 * `nulls` are excluded, so ordinary orders — and historical rows written before this
 * column existed — are unaffected. Rows with the same key on the same order are refused,
 * which is precisely the double-join.
 */
create unique index if not exists order_items_order_idempotency_key
  on order_items (order_id, idempotency_key)
  where idempotency_key is not null;
