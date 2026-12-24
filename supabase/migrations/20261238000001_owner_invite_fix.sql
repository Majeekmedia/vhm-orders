-- ============================================================================
-- Fix: 20261238000000_owner_invitation.sql dropped `extensions` from search_path
-- ============================================================================
-- Same mistake as 20261213400000: pgcrypto's `digest()` lives in the `extensions`
-- schema on Supabase, and the owner-invitation migration set
--     set search_path = public
-- so `digest(raw_token, 'sha256')` resolved to nothing and both accept functions
-- failed with "function digest(text, unknown) does not exist".
--
-- The earlier fix (20261213500000) had the right combination:
--     set search_path = public, extensions
--     token_digest := encode(extensions.digest(raw_token, 'sha256'), 'hex');
-- `encode` is pg_catalog (unqualified); `digest` must be schema-qualified.
--
-- This redefines both functions WITH the is_owner behaviour from the previous
-- migration and WITH the correct search_path.
-- ============================================================================

create or replace function accept_invitation(raw_token text)
returns table (business_id uuid, member_created boolean, reason text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  token_digest   text;
  invitation     invitations%rowtype;
  current_user_id uuid := auth.uid();
  existing       uuid;
begin
  if current_user_id is null then
    return query select null::uuid, false, 'not_authenticated';
    return;
  end if;

  token_digest := encode(extensions.digest(raw_token, 'sha256'), 'hex');

  select * into invitation
  from invitations i
  where i.token_hash = token_digest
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
      invitation.business_id, current_user_id, invitation.role_id,
      invitation.display_name, 'active', invitation.is_owner
    );
  else
    update business_members
    set status = 'active',
        is_owner = business_members.is_owner or invitation.is_owner
    where id = existing;
  end if;

  update invitations
  set status = 'accepted', accepted_at = now(), accepted_by = current_user_id
  where id = invitation.id;

  return query select invitation.business_id, true, 'accepted';
end;
$$;

revoke all on function accept_invitation(text) from public;
grant execute on function accept_invitation(text) to authenticated;

create or replace function accept_invitation_for(raw_token text, target_user uuid)
returns table (business_id uuid, member_created boolean, reason text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  token_digest text;
  invitation   invitations%rowtype;
  target_email text;
  existing     uuid;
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

  token_digest := encode(extensions.digest(raw_token, 'sha256'), 'hex');

  select * into invitation
  from invitations i
  where i.token_hash = token_digest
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
      invitation.business_id, target_user, invitation.role_id,
      invitation.display_name, 'active', invitation.is_owner
    );
  else
    update business_members
    set status = 'active',
        is_owner = business_members.is_owner or invitation.is_owner
    where id = existing;
  end if;

  update invitations
  set status = 'accepted', accepted_at = now(), accepted_by = target_user
  where id = invitation.id;

  return query select invitation.business_id, true, 'accepted';
end;
$$;

revoke all on function accept_invitation_for(text, uuid) from public;
revoke all on function accept_invitation_for(text, uuid) from authenticated;
grant execute on function accept_invitation_for(text, uuid) to service_role;
