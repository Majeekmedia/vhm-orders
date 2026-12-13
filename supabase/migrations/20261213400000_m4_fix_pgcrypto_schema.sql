-- ============================================================================
-- M4 · Fix: pgcrypto lives in the `extensions` schema, not `public`
-- ============================================================================
-- Both invitation functions called bare `digest(raw_token, 'sha256')`. On Supabase,
-- pgcrypto is installed into the `extensions` schema, so the bare call resolves against
-- `search_path` and fails with:
--
--     function digest(text, unknown) does not exist
--
-- This is the same class of bug as `gen_random_bytes` in the M2 migration. A migration
-- that applies cleanly is not evidence that its functions run — the failure only
-- appears when a function is *called*.
--
-- The fix qualifies every pgcrypto call with its schema. Both functions are redefined
-- here in full; `create or replace` keeps the existing grants, and they are re-stated
-- anyway so the security boundary is visible in one place.
-- ============================================================================

-- ── accept_invitation: browser-driven path, uses auth.uid() ──────────────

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

  token_digest := extensions.encode(extensions.digest(raw_token, 'sha256'), 'hex');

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
      invitation.display_name, 'active', false
    );
  else
    update business_members set status = 'active' where id = existing;
  end if;

  update invitations
  set status = 'accepted', accepted_at = now(), accepted_by = current_user_id
  where id = invitation.id;

  return query select invitation.business_id, true, 'accepted';
end;
$$;

revoke all on function accept_invitation(text) from public;
grant execute on function accept_invitation(text) to authenticated;

-- ── accept_invitation_for: server-side path, explicit user id ────────────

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

  token_digest := extensions.encode(extensions.digest(raw_token, 'sha256'), 'hex');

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
      invitation.business_id, target_user, invitation.role_id,
      invitation.display_name, 'active', false
    );
  else
    update business_members set status = 'active' where id = existing;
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
