-- ============================================================================
-- Signup: which venue types the business has (client decision 2026-12-24)
-- ============================================================================
-- The client's requirement:
--
--   "when the owner is setting up their business account in the platform it should ask
--    like a checkbox what venues their business have while showing the restaurant, bar,
--    basketball court and hotel so moving forward they can easily see the options and
--    permissions to use for those specific venues."
--
-- Today a signup request captures ONE `business_type` (a single enum value) and a
-- `venue_count`. A compound business (restaurant + bar + court + hotel) cannot say so.
--
-- This adds `venue_types text[]` to `signup_requests`: the list of venue kinds the
-- business actually has. It is additive - existing rows keep their single
-- `business_type` and a null array, which the reader treats as "the one type they
-- chose".
-- ============================================================================

alter table signup_requests
  add column if not exists venue_types text[] not null default '{}'::text[];

comment on column signup_requests.venue_types is
  'Venue kinds the business has (restaurant, bar, hotel, court). Client decision 2026-12-24: a compound business ticks every kind it runs. Empty means the single business_type column is the only signal.';
