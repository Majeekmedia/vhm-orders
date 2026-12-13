-- ============================================================================
-- M4 · accept_invitation_for(raw_token, target_user)
-- ============================================================================
-- ## Why this exists
--
-- `accept_invitation(raw_token)` reads `auth.uid()`, which is correct for the
-- browser-driven path: the invitee signs in and accepts with their own session.
--
-- It cannot serve the *server-side* path. When the account is created by the service
-- role (because `signUp` sends a confirmation email and Supabase's built-in SMTP
-- throttles to a handful per hour — see the invitations migration header), there is no
-- user JWT on the connection, so `auth.uid()` is null and the function returns
-- `not_authenticated`.
--
-- Passing the user id in is safe **only** because this function is not executable by
-- `authenticated`: the caller must hold the service-role key, which already means it
-- can do anything. What is *not* safe is the reverse — exposing a "create membership
-- for arbitrary user" capability to a normal session — so the grant list below is the
-- security boundary, and it is deliberately one line wide.
--
-- ## What it does not change
--
-- Every eligibility rule is identical to `accept_invitation`: the token must exist,
-- the invitation must be pending, unexpired, and the target user's email must match
-- the address the invitation was sent to. That last check is what stops this function
-- from being a "join any business" primitive if the service key ever leaked into a
-- narrower context.
-- ============================================================================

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
      false
    );
  else
    update business_members set status = 'active' where id = existing;
  end if;

  update invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = target_user
  where id = invitation.id;

  return query select invitation.business_id, true, 'accepted';
end;
$$;

-- Service role only. Deliberately NOT granted to `authenticated`: any signed-in user
-- could otherwise create a membership for an arbitrary user id.
revoke all on function accept_invitation_for(text, uuid) from public;
revoke all on function accept_invitation_for(text, uuid) from authenticated;
grant execute on function accept_invitation_for(text, uuid) to service_role;

comment on function accept_invitation_for(text, uuid) is
  'Service-role-only acceptance for the server-side signup path. Re-checks expiry, status and that the target user email matches the invitation.';
