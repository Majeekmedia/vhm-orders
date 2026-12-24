-- ============================================================================
-- Customer accounts (client decision 2026-12-24)
-- ============================================================================
-- The first customer-account milestone: history + saved details.
--
-- ## What is added, and why only this
--
-- 1. `customers.user_id` - links a per-business customer record to the one
--    Supabase auth user that signs in. One auth user can hold one `customers` row
--    per business they have ordered from; a partial unique index enforces that.
--    (A `customers` row is per-business by design, so the same phone at two
--    businesses is two records. The login is global; the records stay per business.)
--
-- 2. `email_verifications` - the "verify your email" link. The account is usable
--    immediately (unverified) because the owner chose not to block sign-up on mail;
--    the dashboard shows an "Email not verified" notice until this is completed.
--    Shaped exactly like `password_resets`: digest only, single use, expires, at
--    most one open per email. It is ours, not Supabase's recovery link, for the same
--    reason password reset is: no /auth/callback route exists in this app.
--
-- Additive only: one nullable column + one new table. No existing row is modified.
-- ============================================================================

-- ── 1. Link a customer record to the signed-in user ──────────────────────────

alter table customers
  add column if not exists user_id uuid references auth.users (id) on delete set null;

comment on column customers.user_id is
  'The Supabase auth user this per-business customer record belongs to (customer account, 2026-12-24). Null for guest orders not yet claimed.';

-- One auth user holds at most one customer record per business. Partial so that
-- unclaimed rows (user_id is null, i.e. guest rows) are unaffected.
create unique index if not exists customers_business_user_key
  on customers (business_id, user_id)
  where user_id is not null;

create index if not exists customers_user_idx
  on customers (user_id)
  where user_id is not null;

-- A signed-in customer may read their own record. The existing member policy
-- (customers_member_read) stays: a business's own staff still see their customers.
drop policy if exists customers_self_read on customers;
create policy customers_self_read on customers
  for select to authenticated
  using (user_id = auth.uid());

-- ── 2. Email verification tokens ─────────────────────────────────────────────

create table if not exists email_verifications (
  id          uuid primary key default gen_random_uuid(),
  -- Stored lowercase, matching password_resets.
  email       text not null,
  -- SHA-256 hex digest of the raw token. The raw token is emailed, never stored.
  token_hash  text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now(),

  constraint email_verifications_email_lower check (email = lower(email)),
  constraint email_verifications_email_shape
    check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint email_verifications_token_is_digest check (token_hash ~ '^[0-9a-f]{64}$')
);

create unique index if not exists email_verifications_token_hash_key
  on email_verifications (token_hash);

-- At most one OPEN verification per email: requesting again supersedes the previous link.
create unique index if not exists email_verifications_open_email_key
  on email_verifications (email)
  where used_at is null;

create index if not exists email_verifications_email_idx on email_verifications (email);

-- Service-role only. No policies: the digest must never be readable from the browser,
-- and the flow is driven entirely by server actions (same as password_resets).
alter table email_verifications enable row level security;

comment on table email_verifications is
  'Single-use customer email verification tokens. Only the SHA-256 digest is stored; the raw token is emailed.';
