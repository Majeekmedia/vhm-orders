-- ============================================================================
-- Venue-level QR codes (client decision 2026-12-24)
-- ============================================================================
-- The client's requirement: the QR code belongs to the VENUE, not to a table.
--
--   "the qrcodes should be venue-level, so the owner just prints same qr code
--    multiple times and places them on strategic areas of the venue - tables for
--    bar and restaurants, walls for basketball courts, reception desk for hotels"
--
-- What changes here:
--
--   1. `venues.qr_token` is added - one unguessable token per venue, the same shape
--      as the existing service point token (16 random bytes as 32 hex characters).
--   2. Each existing venue is BACKFILLED from the token of its lowest-sorted
--      service point, so a sticker already printed and stuck to a table keeps
--      working and simply becomes that venue's QR. A venue with no service
--      points gets a fresh token.
--   3. `service_points.qr_token` is NOT dropped. A sticker already printed for a
--      table still resolves: the resolver tries the venue token first, then the
--      service point token (legacy path) and treats it as "this venue, this
--      table already chosen". New printing only ever issues venue QR codes.
--
-- Nothing is deleted and nothing is rewritten except the new column. The
-- migration is additive and safe to re-run.
-- ============================================================================

alter table venues
  add column if not exists qr_token text;

/*
 * Backfill: adopt an existing table sticker as the venue's QR where one exists.
 *
 * Oldest-sorted point wins so the choice is deterministic run to run. `distinct on`
 * keeps one row per venue. The tokens are already globally unique (the service
 * points unique index), so copying one cannot collide with another venue's token.
 */
update venues v
set qr_token = picked.qr_token
from (
  select distinct on (venue_id)
    venue_id,
    qr_token
  from service_points
  where qr_token is not null and char_length(qr_token) >= 16
  order by venue_id, sort_order, created_at
) picked
where v.id = picked.venue_id
  and v.qr_token is null;

-- Any venue still without one (no service points yet) gets a fresh token.
update venues
set qr_token = encode(extensions.gen_random_bytes(16), 'hex')
where qr_token is null;

/* NOT NULL + the same length rule the service point token carries. */
alter table venues
  alter column qr_token set not null;

alter table venues
  alter column qr_token set default encode(extensions.gen_random_bytes(16), 'hex');

alter table venues
  drop constraint if exists venues_qr_token_len;

alter table venues
  add constraint venues_qr_token_len check (char_length(qr_token) >= 16);

/*
 * A token is a public door into one venue's menu, so it must be unique across the
 * whole platform: two venues sharing a token would make one venue's sticker open
 * another venue's menu.
 */
drop index if exists venues_qr_token_key;
create unique index venues_qr_token_key on venues (qr_token);

comment on column venues.qr_token is
  'Unguessable token encoded by this venue''s printed QR code. One per venue; the same code can be printed many times and placed anywhere in the venue. Resolves to this venue, and on scan the guest is asked for a table when venues.ask_table_on_scan is true.';
