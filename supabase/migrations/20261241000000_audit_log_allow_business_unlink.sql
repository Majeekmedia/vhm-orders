-- ============================================================================
-- Platform: deleting a business must be possible even though audit_log has rows
-- ============================================================================
-- The platform console can now delete a business and everything it owns
-- (client request 2026-12-25). Every child table is `on delete cascade`, so the
-- delete is a single statement - except for one.
--
-- `audit_log.business_id` is declared `on delete set null` on purpose (design.md ->
-- data model: `business_id NULL`), so the platform keeps its own record of what was
-- done even after the business is gone. That intent was unreachable, though:
-- `audit_log_no_update` (20261211000000_m2_tenancy_foundation.sql) raises on EVERY
-- update, and a `set null` cascade IS an update. So deleting any business that had
-- ever been approved, activated or audited failed with:
--
--   audit_log is append-only; corrections must be new rows
--
-- Verified against the live database before writing this: a business with catalogue,
-- orders, ledger, payouts, wallet and platform ledger all cascade-deleted cleanly; a
-- business with one audit_log row was refused.
--
-- The rule, stated precisely (same shape as the m3 / m6 cascade fixes):
--
--   * An UPDATE is refused always, EXCEPT the one unlink Postgres performs when the
--     business a row points at is deleted: business_id goes from a value to null and
--     every other column is byte-for-byte unchanged.
--   * A DELETE is refused always. History is not deleted with the tenant - that is
--     exactly what FR-062 ("records are not editable or deletable through the
--     application") is protecting. The row survives with a null business link.
--   * An INSERT is untouched.
--
-- The narrow exception is written as a whole-row comparison with business_id removed,
-- so it cannot be widened by accident: changing `action`, `before`, `after`, the actor
-- or the timestamp still fails, and so does unlinking a row whose business still
-- exists (a hand-written UPDATE has no reason to clear business_id).
--
-- Additive only: replaces one trigger function. No row is modified or removed.
-- ============================================================================

create or replace function audit_log_is_append_only()
returns trigger
language plpgsql
as $$
begin
  -- The single permitted mutation: the ON DELETE SET NULL cascade clearing the
  -- business reference of a row whose business was just deleted. Every other column
  -- must be identical; `to_jsonb(...) - 'business_id'` compares the full row without
  -- the one field that is allowed to move, and treats NULLs as equal.
  --
  -- The business is already gone when this runs (with ON DELETE SET NULL Postgres
  -- deletes the parent row first, then fires the referential action), so checking
  -- that is a second lock on the same door: a hand-written UPDATE cannot null
  -- business_id while the business still exists.
  if tg_op = 'UPDATE'
     and old.business_id is not null
     and new.business_id is null
     and (to_jsonb(new) - 'business_id') = (to_jsonb(old) - 'business_id')
     and not exists (select 1 from businesses b where b.id = old.business_id)
  then
    return new;
  end if;

  raise exception 'audit_log is append-only; corrections must be new rows';
end;
$$;

comment on function audit_log_is_append_only() is
  'Refuses every UPDATE and DELETE of audit history. Exception: Postgres clearing business_id when that business is deleted (the original ON DELETE SET NULL intent).';
