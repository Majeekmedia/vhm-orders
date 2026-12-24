-- ============================================================================
-- Password reset (client request 2026-12-24)
-- ============================================================================
-- The platform had no way to recover a forgotten password. This adds the storage
-- for a single-use reset token, shaped like `invitations`:
--
--   * only the SHA-256 digest is stored (the raw token lives in the email link)
--   * single use, with an expiry
--   * one open reset per email at a time (a new request replaces the old one)
--
-- The reset is consumed by a server action using the service role, which then calls
-- auth.admin.updateUserById to set the password. That avoids depending on Supabase's
-- own recovery redirect (which needs an /auth/callback this app does not have).
-- ============================================================================

create table if not exists password_resets (
  id          uuid primary key default gen_random_uuid(),
  -- Stored lowercase; the lookup is by token digest, this is for the "replace old
  -- open reset for the same address" step and for audit reads.
  email       text not null,
  -- SHA-256 hex digest of the raw token. The raw token is emailed, never stored.
  token_hash  text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now(),

  constraint password_resets_email_lower check (email = lower(email)),
  constraint password_resets_email_shape
    check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint password_resets_token_is_digest check (token_hash ~ '^[0-9a-f]{64}$')
);

create unique index if not exists password_resets_token_hash_key
  on password_resets (token_hash);

-- At most one OPEN reset per email: requesting again supersedes the previous link.
create unique index if not exists password_resets_open_email_key
  on password_resets (email)
  where used_at is null;

create index if not exists password_resets_email_idx on password_resets (email);

-- Service-role only. No policy grants a signed-in or anonymous caller any access:
-- the token digest must never be readable from the browser, and this flow is driven
-- entirely by server actions. RLS with no policies denies everyone except the
-- service role, which bypasses RLS.
alter table password_resets enable row level security;

comment on table password_resets is
  'Single-use password reset tokens. Only the SHA-256 digest is stored; the raw token is emailed.';
