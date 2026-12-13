-- ============================================================================
-- M4 · Fix: `encode` is in pg_catalog, only `digest` is in extensions
-- ============================================================================
-- The previous fix over-corrected: it qualified BOTH functions with `extensions`.
-- On Supabase, pgcrypto is installed into `extensions`, so `digest` must be qualified
-- — but `encode` is a core function in `pg_catalog`, and `extensions.encode(...)` does
-- not exist.
--
--     extensions.digest(bytea, text)   ✓  (pgcrypto, in `extensions`)
--     pg_catalog.encode(bytea, text)   ✓  (core, resolves unqualified)
--
-- `encode` therefore needs NO qualifier. Writing `extensions.encode` swapped one
-- "function does not exist" error for another, which is why this took two attempts:
-- the first failure was real, the second was introduced by the fix.
--
-- Lesson worth stating plainly: when a function is not found, check which schema each
-- FUNCTION belongs to individually. Assuming a group of related functions share a
-- schema is how a fix becomes a second bug.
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

  -- digest: pgcrypto, in `extensions` → qualified. encode: pg_catalog → unqualified.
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
