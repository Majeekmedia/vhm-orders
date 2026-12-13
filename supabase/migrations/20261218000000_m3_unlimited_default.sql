-- ============================================================================
-- M3 · Make "unlimited" the database default for extra quantities
-- ============================================================================
-- The previous migration changed the *constraint* to allow 0 (unlimited) and lifted the
-- caps on existing rows, but left the column DEFAULT at 1. That is half a change:
--
--   - A new option created through the UI was fine, because the form sends 0 explicitly.
--   - A new option created any other way (a script, a future screen, a raw insert)
--     silently defaulted to 1 — quietly reintroducing the limit the client asked to
--     remove.
--
-- Found by a test asserting the default, not by reading the migration. A default that
-- disagrees with the documented convention is a bug that only shows up on the path nobody
-- looks at.
-- ============================================================================

alter table modifiers
  alter column max_quantity set default 0;

comment on column modifiers.max_quantity is
  'Maximum of this option per line. DEFAULT 0 = unlimited. 999 is a technical ceiling to protect money arithmetic, not a product limit.';
