-- ============================================================================
-- M4 remainder · Staff invitations (FR-043)
-- ============================================================================
-- Until now a staff account could only be created by shell access. That made the
-- product unusable for a real business: a restaurant owner cannot be asked to run a
-- Node script to hire a waiter.
--
-- ## Why an invitations table rather than "just create the user"
--
-- `auth.admin.createUser` creates an account immediately, with a password nobody
-- knows. That is wrong in three ways:
--
--   1. The account exists before the person agrees to it — you can be "signed up" to
--      a business you have never heard of.
--   2. If the invite email fails, there is an orphan account nobody can use.
--   3. There is nothing to revoke. "Remove this pending invitation" needs a row.
--
-- So an invitation is a **record**, not an account. The account is created only when
-- the invitee accepts and sets a password.
--
-- ## Why the token is stored hashed and constrained
--
-- The invitation link is a bearer credential: whoever holds it can join the business.
-- A leaked database backup would then be a set of working invitation links. Storing
-- only a SHA-256 of the token means the backup is not enough to use one, and the raw
-- token exists only in the email.
--
-- The column is constrained to the hex length of a SHA-256 digest so a bug cannot
-- quietly store a raw token in it.
--
-- ## Expiry and single use
--
-- `expires_at` defaults to seven days: long enough for a busy manager to get to it,
-- short enough that an old email in a mailbox is not a standing door key.
-- `accepted_at` makes it single-use — accepting twice must not create two memberships.
-- ============================================================================

do $$ begin
  create type invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
exception when duplicate_object then null; end $$;

create table if not exists invitations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references businesses (id) on delete cascade,
  email        text not null,
  display_name text not null default '',
  role_id      uuid not null references roles (id) on delete cascade,
  -- SHA-256 hex digest of the raw token. The raw token is emailed, never stored.
  token_hash   text not null,
  status       invitation_status not null default 'pending',
  invited_by   uuid references auth.users (id) on delete set null,
  expires_at   timestamptz not null default (now() + interval '7 days'),
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),

  -- Normalised on write so lookups and uniqueness are case-insensitive.
  constraint invitations_email_lower check (email = lower(email)),
  constraint invitations_email_shape check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint invitations_token_is_digest check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint invitations_name_len check (char_length(display_name) <= 120),
  -- An accepted invitation must record when and by whom.
  constraint invitations_accepted_consistent check (
    (status = 'accepted' and accepted_at is not null)
    or (status <> 'accepted' and accepted_at is null)
  )
);

create unique index if not exists invitations_token_key on invitations (token_hash);

/*
 * Only one PENDING invitation per email per business.
 *
 * Deliberately partial: once an invitation is accepted, revoked or expired, a new one
 * may be created for the same address. A full unique constraint would make a
 * re-invitation impossible after a typo in the first one.
 */
create unique index if not exists invitations_one_pending_per_email
  on invitations (business_id, email)
  where status = 'pending';

create index if not exists invitations_business_idx
  on invitations (business_id, created_at desc);
create index if not exists invitations_email_idx on invitations (email);

alter table invitations enable row level security;

-- A manager may read their business's invitations, so the staff screen can list them.
drop policy if exists invitations_member_read on invitations;
create policy invitations_member_read on invitations
  for select to authenticated
  using (has_business_access(business_id));

comment on table invitations is
  'Pending staff invitations. The account is created only on acceptance, never before.';
comment on column invitations.token_hash is
  'SHA-256 hex of the raw token. The raw token is emailed and never stored or logged.';

-- ── Acceptance RPC ────────────────────────────────────────────────────────
-- Accepting must be a single atomic step: read the invitation, verify it is still
-- usable, create the membership, mark it accepted. If any part is done separately a
-- crash between them leaves either a membership with a live invitation or an
-- invitation consumed with no membership.
--
-- SECURITY DEFINER because the accepting user is authenticated but not yet a member
-- of the business — RLS on `business_members` would (correctly) refuse the insert.
-- The function is the one narrow path that is allowed to do it, and it re-checks
-- everything itself rather than trusting its caller.

create or replace function accept_invitation(raw_token text)
returns table (business_id uuid, member_created boolean, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  digest        text;
  invitation    invitations%rowtype;
  current_user_id uuid := auth.uid();
  existing      uuid;
begin
  if current_user_id is null then
    return query select null::uuid, false, 'not_authenticated';
    return;
  end if;

  digest := encode(digest(raw_token, 'sha256'), 'hex');

  select * into invitation
  from invitations i
  where i.token_hash = digest
  for update;

  if not found then
    return query select null::uuid, false, 'not_found';
    return;
  end if;

  if invitation.status <> 'pending' then
    return query select invitation.business_id, false, 'already_used';
    return;
  end if;

  if invitation.expires_at <= now() then
    update invitations set status = 'expired' where id = invitation.id;
    return query select invitation.business_id, false, 'expired';
    return;
  end if;

  -- The signed-in user's email must match the invitation. Without this, a forwarded
  -- link lets a different account join the business.
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> invitation.email then
    return query select invitation.business_id, false, 'wrong_account';
    return;
  end if;

  select bm.id into existing
  from business_members bm
  where bm.business_id = invitation.business_id
    and bm.user_id = current_user_id;

  if existing is null then
    insert into business_members (
      business_id, user_id, role_id, display_name, status, is_owner
    ) values (
      invitation.business_id,
      current_user_id,
      invitation.role_id,
      invitation.display_name,
      'active',
      false
    );
  else
    -- Already a member (a second invitation, or an owner being re-invited). Do not
    -- downgrade their role or ownership — just mark the invitation used.
    update business_members
    set status = 'active'
    where id = existing;
  end if;

  update invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = current_user_id
  where id = invitation.id;

  return query select invitation.business_id, true, 'accepted';
end;
$$;

revoke all on function accept_invitation(text) from public;
grant execute on function accept_invitation(text) to authenticated;

comment on function accept_invitation(text) is
  'Atomically consumes an invitation and creates the membership. Re-checks expiry, status and that the signed-in email matches.';
