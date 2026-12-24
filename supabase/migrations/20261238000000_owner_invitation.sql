-- ============================================================================
-- Owner invitation (client decision 2026-12-24): let an owner be INVITED properly
-- ============================================================================
-- Previously: approving a signup created the owner's auth user with no password and
-- sent nothing, so the owner could never sign in without a manual password reset.
-- The staff invitation flow already exists and works; this makes it carry ownership
-- too, so the admin can hand the owner a copyable invite link (same pattern as staff).
--
-- Two parts, additive:
--   1. `invitations.is_owner` - marks an invitation as "join as the OWNER".
--   2. `accept_invitation` / `accept_invitation_for` honour that flag: the resulting
--      membership gets `is_owner = true`, so the invitee becomes the business owner
--      (full control, every permission) rather than plain staff.
-- ============================================================================

alter table invitations
  add column if not exists is_owner boolean not null default false;

comment on column invitations.is_owner is
  'True when this invitation makes the invitee the OWNER of the business (full control). Default false = ordinary staff.';

-- ── accept_invitation (browser path, signed-in user) ─────────────────────────

create or replace function accept_invitation(raw_token text)
returns table (business_id uuid, member_created boolean, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  digest         text;
  invitation     invitations%rowtype;
  current_user_id uuid := auth.uid();
  existing       uuid;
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

  -- The signed-in user's email must match the invitation.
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
      invitation.is_owner
    );
  else
    -- Already a member: do not downgrade ownership; if this invitation IS an owner
    -- invite, promote to owner.
    update business_members
    set status = 'active',
        is_owner = business_members.is_owner or invitation.is_owner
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

-- ── accept_invitation_for (service-role path used by the invite accept form) ──

create or replace function accept_invitation_for(raw_token text, target_user uuid)
returns table (business_id uuid, member_created boolean, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  digest     text;
  invitation invitations%rowtype;
  target_email text;
  existing   uuid;
begin
  if target_user is null then
    return query select null::uuid, false, 'not_authenticated';
    return;
  end if;

  select lower(u.email) into target_email
  from auth.users u
  where u.id = target_user;

  if target_email is null then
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

  -- The account being granted membership must be the address the invitation was sent
  -- to. Without this the function is a "join any business" primitive.
  if target_email <> invitation.email then
    return query select invitation.business_id, false, 'wrong_account';
    return;
  end if;

  select bm.id into existing
  from business_members bm
  where bm.business_id = invitation.business_id
    and bm.user_id = target_user;

  if existing is null then
    insert into business_members (
      business_id, user_id, role_id, display_name, status, is_owner
    ) values (
      invitation.business_id,
      target_user,
      invitation.role_id,
      invitation.display_name,
      'active',
      invitation.is_owner
    );
  else
    update business_members
    set status = 'active',
        is_owner = business_members.is_owner or invitation.is_owner
    where id = existing;
  end if;

  update invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = target_user
  where id = invitation.id;

  return query select invitation.business_id, true, 'accepted';
end;
$$;

revoke all on function accept_invitation_for(text, uuid) from public;
revoke all on function accept_invitation_for(text, uuid) from authenticated;
grant execute on function accept_invitation_for(text, uuid) to service_role;
