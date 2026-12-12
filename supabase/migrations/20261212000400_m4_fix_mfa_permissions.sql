-- ============================================================================
-- M4 · Fix MFA enforcement (permission on auth.mfa_factors)
-- ============================================================================
-- The previous migration queried `auth.mfa_factors` directly inside a policy and a
-- view. That table is not readable by the `authenticated` role, so the policy
-- failed closed with `permission denied for table mfa_factors` — which blocked the
-- bootstrap read it was meant to allow, locking an un-enrolled admin out entirely.
--
-- Caught by the live test, not by review: the policy looked correct.
--
-- The fix is a SECURITY DEFINER helper that answers one narrow question. Function
-- ownership runs as the migration role, which can read auth.mfa_factors, while the
-- caller only ever sees a boolean. No row, no factor id, no secret is exposed.
-- ============================================================================

/*
 * Does this user have at least one verified MFA factor?
 *
 * SECURITY DEFINER with a pinned search_path. Returns only a boolean, so calling it
 * reveals nothing about which factors exist or when they were added.
 */
create or replace function user_has_verified_factor(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = target_user
      and f.status = 'verified'
  );
$$;

-- Only a signed-in user may ask, and only about a user id they already know.
revoke all on function user_has_verified_factor(uuid) from public;
grant execute on function user_has_verified_factor(uuid) to authenticated, service_role;

comment on function user_has_verified_factor(uuid) is
  'Boolean only. Used by RLS to permit the aal1 bootstrap read for un-enrolled admins.';

-- ── Rebuild the platform_admins read policy on the helper ──────────────────
drop policy if exists platform_admins_self_read on platform_admins;
drop policy if exists platform_admins_require_aal2 on platform_admins;

-- Permissive: you may read your own row. Whether you are still gated by aal2 is
-- decided by the restrictive policy below.
create policy platform_admins_self_read on platform_admins
  for select to authenticated
  using (user_id = auth.uid());

-- Restricted. Admins must be at aal2 for everything EXCEPT the narrow bootstrap
-- case: reading only their own row while they have no verified factor yet.
create policy platform_admins_require_aal2 on platform_admins
  as restrictive
  for all
  to authenticated
  using (
    session_is_aal2()
    or (
      -- bootstrap: own row only, and only until a factor is verified
      user_id = auth.uid()
      and not user_has_verified_factor(auth.uid())
    )
  )
  with check (session_is_aal2());

-- ── Rebuild the observation view on the helper ─────────────────────────────
-- The view is for humans auditing who has not enrolled. It runs with the caller's
-- rights, so it must not touch auth.mfa_factors directly.
--
-- `drop` is required before `create`: Postgres refuses to rename a view column with
-- CREATE OR REPLACE, and the previous version exposed `verified_factors` (a count)
-- while this one exposes a boolean. The view holds no data, so dropping it loses
-- nothing.
drop view if exists platform_admin_mfa_status;

create view platform_admin_mfa_status
with (security_invoker = true)
as
select
  pa.user_id,
  pa.name,
  pa.created_at,
  user_has_verified_factor(pa.user_id) as has_verified_factor
from platform_admins pa;

comment on view platform_admin_mfa_status is
  'Admins with has_verified_factor = false are not yet MFA-compliant. Audited, not hidden.';
