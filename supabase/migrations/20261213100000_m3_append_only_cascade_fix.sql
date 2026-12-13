-- ============================================================================
-- M3 · Fix: append-only must not block deletion of the owning business
-- ============================================================================
-- The M3 trigger on `stock_adjustments` raised on any UPDATE or DELETE. That is the
-- right rule for history — but it also blocked `DELETE FROM businesses`, because the
-- cascade deletes the adjustments and the trigger cannot tell a cascade from a
-- tampering attempt.
--
-- The result was worse than the problem: a business could not be deleted at all.
-- Found while removing test rows, not by a test — because no test deleted a business
-- that had stock history.
--
-- The correct rule, stated precisely:
--
--   * An UPDATE is always refused. History is written once.
--   * A DELETE is refused while the owning business still exists. This is the
--     tampering case: someone removing an inconvenient adjustment line.
--   * A DELETE is ALLOWED when the owning business is gone. This is the cascade case:
--     erasing a tenant takes its audit trail with it, which is the only coherent
--     behaviour. Keeping adjustment rows for a business that no longer exists would
--     leave orphaned history referring to nothing.
--
-- Ordering note: with `on delete cascade`, Postgres deletes the parent row first and
-- then fires the cascade. So by the time this trigger runs for the child, the
-- business row is already absent — which is exactly the condition tested here.
-- ============================================================================

create or replace function stock_adjustments_is_append_only()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    -- Allowed only when the owning business no longer exists (tenant erasure).
    if exists (select 1 from businesses b where b.id = old.business_id) then
      raise exception
        'stock_adjustments is append-only; record a correcting entry instead'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  raise exception
    'stock_adjustments is append-only; record a correcting entry instead'
    using errcode = 'restrict_violation';
end;
$$;

comment on function stock_adjustments_is_append_only() is
  'Refuses UPDATE always. Refuses DELETE while the owning business exists; permits it during tenant cascade deletion.';
