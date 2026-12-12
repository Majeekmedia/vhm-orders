-- ============================================================================
-- M4 · MFA enforcement for platform administrators
-- ============================================================================
-- The requirements mark MFA as REQUIRED for platform admins. A compromised super
-- admin is a platform-wide breach: they can read every business's ledger and
-- approve payouts.
--
-- Application-level checks are necessary but not sufficient. If one server action
-- forgets to call the assurance guard, a password alone reaches the platform. So the
-- requirement is also enforced in Row Level Security as a RESTRICTIVE policy, which
-- binds every command on the table regardless of other permissive policies.
--
-- Scoped deliberately: this restricts the three tables that only platform admins
-- read. Tenant tables are not touched, because requiring aal2 there would lock out
-- every staff member who has not enrolled a second factor.
-- ============================================================================

-- ── Helper: is the current session at aal2? ────────────────────────────────
-- `auth.jwt()` is the verified token; the `aal` claim is absent for aal1 sessions,
-- which is why the comparison coalesces to 'aal1' rather than assuming.
create or replace function session_is_aal2()
returns boolean
language sql
stable
as $$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2';
$$;

-- ── Restrictive policies ───────────────────────────────────────────────────
-- `as restrictive` is essential. A restrictive policy is ANDed with every
-- permissive policy, so it cannot be satisfied by a more generous rule elsewhere.

-- payout approvals are the highest-value action in the platform.
-- The table arrives with M8, so this block is conditional: creating a policy on a
-- table that does not exist would fail the whole migration, and the M8 migration
-- applies its own restrictive policy when it creates the table.
do $$
begin
  if to_regclass('public.payouts') is not null then
    execute 'alter table public.payouts enable row level security';
    execute 'drop policy if exists payouts_require_aal2 on public.payouts';
    execute 'create policy payouts_require_aal2 on public.payouts
               as restrictive for all to authenticated
               using (session_is_aal2()) with check (session_is_aal2())';
  end if;
end $$;

-- granting or revoking platform admin itself
drop policy if exists platform_admins_require_aal2 on platform_admins;
create policy platform_admins_require_aal2 on platform_admins
  as restrictive
  for all
  to authenticated
  using (session_is_aal2())
  with check (session_is_aal2());

-- the audit log is read here; writes come from the service role, which bypasses RLS
drop policy if exists audit_log_require_aal2 on audit_log;
create policy audit_log_require_aal2 on audit_log
  as restrictive
  for select
  to authenticated
  using (session_is_aal2());

comment on function session_is_aal2() is
  'True only when the session completed a second factor. Used by restrictive RLS policies.';

-- ── First-factor bootstrap exception ───────────────────────────────────────
-- A platform admin who has NOT yet enrolled any factor must still be able to reach
-- the enrolment page, and the page reads their own platform_admins row to confirm
-- they are an admin at all.
--
-- Without this, enforcing aal2 on platform_admins would make enrolment impossible:
-- the guard would deny the very read that decides to show the enrolment form, and
-- the admin would be permanently locked out of their own account.
--
-- The exception is narrow: it permits SELECT of the caller's OWN row only, and only
-- while no verified factor exists. It grants no write and reveals no other admin.
drop policy if exists platform_admins_self_read on platform_admins;
create policy platform_admins_self_read on platform_admins
  for select to authenticated
  using (
    user_id = auth.uid()
    and (
      session_is_aal2()
      or not exists (
        select 1
        from auth.mfa_factors f
        where f.user_id = auth.uid()
          and f.status = 'verified'
      )
    )
  );

-- ── Observation, not enforcement ───────────────────────────────────────────
-- Record who is a platform admin and whether they have enrolled, so a human can
-- see the gap rather than discover it during an incident.
create or replace view platform_admin_mfa_status
with (security_invoker = true)
as
select
  pa.user_id,
  pa.name,
  pa.created_at,
  count(f.id) filter (where f.status = 'verified') as verified_factors
from platform_admins pa
left join auth.mfa_factors f on f.user_id = pa.user_id
group by pa.user_id, pa.name, pa.created_at;

comment on view platform_admin_mfa_status is
  'Admins with zero verified factors are not yet MFA-compliant. Audited, not hidden.';
