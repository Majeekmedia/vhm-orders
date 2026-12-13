-- ============================================================================
-- M3/FR-011 · Remove the caps on extras
-- ============================================================================
-- The client's instruction, verbatim: "do not limit the add on options ... customers can
-- add as much as they want".
--
-- The caps I seeded were my invention, not a requirement. They were wrong for two reasons:
--
--   1. **They were arbitrary.** "Up to 4 distinct extras, 3 of each" has no basis in the
--      business's needs. A large table ordering rice for six people legitimately wants
--      six extra chicken.
--   2. **They silently changed the order.** Hitting the group cap dropped the oldest
--      choice, so a customer who tapped a fifth extra lost the first one without being
--      told. That is worse than refusing.
--
-- ## The convention
--
-- `0` means **unlimited**, matching `modifier_groups.max_select` which already uses 0 that
-- way. One convention for one idea, rather than a special value per column.
--
-- ## What is NOT removed
--
-- A technical ceiling of 999 per option stays, in the database and in the server. This is
-- not a product limit — it is an integer-overflow guard. A payload claiming 2^31 extra
-- beef would produce a total that overflows a bigint multiplication, and an overflowed
-- price is a money bug. 999 is far above any real order and far below any overflow.
-- ============================================================================

-- ── Per-option quantity: 0 now means unlimited ────────────────────────────

alter table modifiers
  drop constraint if exists modifiers_max_quantity_sane;

alter table modifiers
  add constraint modifiers_max_quantity_sane check (max_quantity between 0 and 999);

comment on column modifiers.max_quantity is
  'Maximum of this option per line. 0 means unlimited (the default). 999 is a technical ceiling to protect money arithmetic, not a product limit.';

-- ── Existing rows: lift every cap this migration introduced ───────────────

/*
 * The seeded demo data was created with artificial caps. Every one of them is lifted.
 *
 * Guarded by the exact values this project seeded (3, 2, 1) so a business that has
 * deliberately set its own cap is not silently overridden. A cap a manager chose is a
 * real decision; a cap I invented is not.
 */
update modifiers
set max_quantity = 0
where max_quantity in (1, 2, 3)
  and group_id in (
    select id from modifier_groups where name = 'Make it a feast'
  );

-- The distinct-options cap on the seeded group becomes unlimited too.
update modifier_groups
set max_select = 0
where name = 'Make it a feast'
  and max_select = 4
  and is_required = false;
