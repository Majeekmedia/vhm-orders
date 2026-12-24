-- ============================================================================
-- Client flow decision 2026-12-22 — scan QR, optionally ask "which table?"
-- ============================================================================
-- The agreed customer flow:
--
--   1. customer scans the venue QR (or the table QR);
--   2. sees the menu;
--   3. IF the venue has table numbers, a popup asks which table they are at
--      (owners can enable/disable this per venue in venue settings);
--   4. selects items, checks out, pays via Paystack;
--   5. on payment approval, staff assigned to the venue get the order, process,
--      serve and mark it completed.
--
-- `venues.ask_table_on_scan` controls step 3. Default TRUE: a venue that has service
-- points (tables) should ask; a venue with none has nothing to ask about and the
-- popup is skipped regardless of the setting.
--
-- One row per venue, additive, safe to apply. The QR itself is unchanged: scanning a
-- table QR still resolves to that exact service point; scanning the venue page lets
-- the guest pick from the venue's tables when this flag is on.
-- ============================================================================

alter table venues
  add column if not exists ask_table_on_scan boolean not null default true;

comment on column venues.ask_table_on_scan is
  'When true, the customer menu asks the guest which table they are at before ordering (if the venue has tables). Owner can turn this off per venue in venue settings.';
