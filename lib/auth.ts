/**
 * Session resolution (NFR-002).
 *
 * Turns a cookie-bound Supabase session into a trusted `Actor` that `lib/policy.ts`
 * can authorise against. Nothing else in the app may construct an Actor.
 *
 * The trust chain, in order, and each link matters:
 *
 *   1. Supabase verifies the JWT signature. We never parse claims ourselves — a
 *      decoded-but-unverified JWT is attacker-controlled JSON.
 *   2. The verified user id is used to load their memberships **with the service
 *      client**, because RLS would hide rows we need in order to decide.
 *   3. Permissions come from the role in the database, filtered against the
 *      declared list so an unknown permission string cannot grant anything.
 *
 * Step 2 and 3 are separate queries on purpose: mixing "who are you" with "what may
 * you do" is how a stale role ends up cached past its revocation.
 */

import { getServiceClient, getServerClient } from './supabase';
import { buildActor, type Actor } from './policy';
import { isPermission } from './permissions';

export interface SignedInUser {
  readonly id: string;
  readonly email: string | null;
  /**
   * The name the person gave at signup (`user_metadata.name`), or null.
   *
   * Only used for display on the customer account dashboard; never for authorisation.
   */
  readonly name: string | null;
  /** The phone given at signup (`user_metadata.phone`), or null. Display only. */
  readonly phone: string | null;
  /**
   * Has this customer verified their email through our own link (2026-12-24)?
   *
   * Deliberately NOT Supabase's `email_confirmed_at`: the owner chose that an account
   * is usable immediately and starts unverified, but Supabase refuses password sign-in
   * while an account is unconfirmed. So the auth user is created confirmed (sign-in
   * works) and this server-only `app_metadata` flag is the real verification state.
   * `app_metadata` cannot be written by the client, only by the service role.
   */
  readonly emailVerified: boolean;
}

/** The verified identity behind the current request, or null. */
export async function getSignedInUser(): Promise<SignedInUser | null> {
  const supabase = await getServerClient();

  // getUser() validates the JWT against Supabase's auth server. Do not replace this
  // with getSession(), which trusts the cookie without verifying it.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const appMeta = data.user.app_metadata as Record<string, unknown> | undefined;
  const userMeta = data.user.user_metadata as Record<string, unknown> | undefined;
  const rawName = userMeta?.['name'];
  const rawPhone = userMeta?.['phone'];
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    name: typeof rawName === 'string' && rawName.trim() !== '' ? rawName.trim() : null,
    phone: typeof rawPhone === 'string' && rawPhone.trim() !== '' ? rawPhone.trim() : null,
    emailVerified: appMeta?.['email_verified'] === true,
  };
}

export interface PlatformAdminCheck {
  readonly isAdmin: boolean;
}

/** Is the signed-in user a platform super admin? */
export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    console.error('[auth] platform admin lookup failed', { code: error.code });
    return false;
  }
  return data !== null;
}

export interface MembershipRow {
  business_id: string;
  role_id: string;
  is_owner: boolean;
  status: string;
  roles: { id: string; role_permissions: { permission: string }[] } | null;
}

/**
 * Build the Actor for the current request.
 *
 * Returns null when there is no session. Returns an Actor with an **empty** venue
 * set when the user has no venue assignment — which means venue-scoped permissions
 * fail closed rather than accidentally granting access to everything.
 *
 * `businessId` is chosen by the caller, because one user may belong to several
 * businesses and the tenant must come from the resolved request, not from a guess.
 */
export async function getActorForBusiness(businessId: string): Promise<Actor | null> {
  const user = await getSignedInUser();
  if (!user) return null;

  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from('business_members')
    .select('business_id, role_id, is_owner, status, roles ( id, role_permissions ( permission ) )')
    .eq('user_id', user.id)
    .eq('business_id', businessId)
    .eq('status', 'active')
    .maybeSingle<MembershipRow>();

  if (error) {
    console.error('[auth] membership lookup failed', { code: error.code });
    return null;
  }
  if (!data) return null;

  // Venue assignments live in their own table so a member can cover several venues.
  const { data: venueRows, error: venueError } = await supabase
    .from('member_venues')
    .select('venue_id')
    .eq('business_id', businessId)
    .eq('user_id', user.id);

  if (venueError) {
    // Fail closed: an unreadable venue list must not become "all venues".
    console.error('[auth] venue lookup failed', { code: venueError.code });
    return null;
  }

  const permissions = (data.roles?.role_permissions ?? []).map((p) => p.permission);

  return buildActor(
    {
      userId: user.id,
      businessId,
      roleId: data.role_id,
      permissions,
      venueIds: (venueRows ?? []).map((r) => r.venue_id as string),
      isOwner: data.is_owner,
      isPlatformAdmin: await isPlatformAdmin(user.id),
    },
    isPermission,
  );
}

/** Build an Actor for a platform admin, who has no business membership. */
export async function getPlatformActor(): Promise<Actor | null> {
  const user = await getSignedInUser();
  if (!user) return null;
  if (!(await isPlatformAdmin(user.id))) return null;

  return buildActor(
    {
      userId: user.id,
      // Platform admins are cross-tenant by design. The empty business id is
      // deliberate: any code path that needs a tenant must not use this actor.
      businessId: '',
      roleId: '',
      permissions: [],
      venueIds: [],
      isOwner: false,
      isPlatformAdmin: true,
    },
    isPermission,
  );
}
