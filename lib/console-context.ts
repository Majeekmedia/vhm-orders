/**
 * Owner/manager console context.
 *
 * The console is **tenant-scoped**: it shows one business, chosen by the signed-in
 * user's membership. The business is never read from the URL.
 *
 * That is the whole security design. If `/console/[slug]` took the slug from the
 * path, every authorisation check downstream would be validating a value the
 * attacker chose. Taking it from the membership row means the only business a user
 * can reach is one they actually belong to.
 *
 * A user may belong to more than one business. In that case the console offers a
 * switcher, and the active choice is stored server-side in a cookie that is
 * validated against their memberships on every request — a forged cookie selects a
 * business they are not a member of, which fails the lookup and is rejected.
 */

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getServiceClient } from './supabase';
import { getSignedInUser } from './auth';
import { buildActor, type Actor } from './policy';
import { isPermission } from './permissions';
import { effectivePermissions } from './member-permissions';
import { consoleMfaRequired, getAssuranceState } from './mfa';

/** Cookie holding the user's chosen business when they belong to several. */
export const ACTIVE_BUSINESS_COOKIE = 'vhm_active_business';

export interface ConsoleBusiness {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: 'pending' | 'active' | 'suspended';
}

export interface ConsoleContext {
  readonly actor: Actor;
  readonly business: ConsoleBusiness;
  /** Every business this user belongs to, for the switcher. */
  readonly memberships: readonly ConsoleBusiness[];
  /**
   * The signed-in account's email address, or null when the auth user has none.
   *
   * Shown in the mobile navigation drawer so a member working several businesses can
   * tell which account they are in. It is the login identifier, not a display name, and
   * it is already visible to the person themselves - nothing new is exposed.
   */
  readonly email?: string | null;
}

interface MembershipRow {
  business_id: string;
  role_id: string;
  is_owner: boolean;
  status: string;
  businesses:
    | { id: string; slug: string; name: string; status: 'pending' | 'active' | 'suspended' }
    | null;
  roles: { id: string; role_permissions: { permission: string }[] } | null;
}

/**
 * Resolve the console context, or null when the user has no business membership.
 *
 * Null means "this user has nowhere to go" — not "use a default business". The
 * caller renders a 404 or a "no business yet" page, never a guess.
 *
 * ## Two-factor gate (client decision 2026-12-27, owner and staff only)
 *
 * When the signed-in member has a verified authenticator factor and this session has
 * not completed it, the request is redirected to `/console/mfa/challenge`. It lives
 * here because every console page, server action and JSON route resolves its context
 * through this function — one gate, no page can forget it.
 *
 * Two screens pass `allowPendingMfa: true` so they stay reachable while the factor is
 * pending: the challenge that resolves it, and the security page that explains it.
 * Customer accounts never reach this module (no membership), so they are unaffected.
 */
export async function getConsoleContext(
  options: { readonly allowPendingMfa?: boolean } = {},
): Promise<ConsoleContext | null> {
  const user = await getSignedInUser();
  if (!user) return null;

  if (options.allowPendingMfa !== true) {
    const assurance = await getAssuranceState();
    if (consoleMfaRequired(assurance)) {
      redirect('/console/mfa/challenge');
    }
  }

  const supabase = getServiceClient();

  // All memberships, so the switcher can be built from one query rather than N.
  const { data, error } = await supabase
    .from('business_members')
    .select(
      'business_id, role_id, is_owner, status, businesses ( id, slug, name, status ), roles ( id, role_permissions ( permission ) )',
    )
    .eq('user_id', user.id)
    .eq('status', 'active')
    .returns<MembershipRow[]>();

  if (error) {
    console.error('[console] membership lookup failed', { code: error.code });
    return null;
  }

  // A membership whose business row is missing is a data-integrity problem; skip it
  // rather than rendering with undefined.
  const usable = (data ?? []).filter((row) => row.businesses !== null);
  if (usable.length === 0) return null;

  const memberships: ConsoleBusiness[] = usable.map((row) => ({
    id: row.businesses!.id,
    slug: row.businesses!.slug,
    name: row.businesses!.name,
    status: row.businesses!.status,
  }));

  // Which business is active? The cookie, validated against the memberships above.
  const cookieStore = await cookies();
  const chosen = cookieStore.get(ACTIVE_BUSINESS_COOKIE)?.value;

  const activeRow =
    (chosen !== undefined ? usable.find((row) => row.business_id === chosen) : undefined) ??
    // Fall back to the user's oldest active membership — deterministic, not random.
    // A forged cookie simply misses here and gets the fallback, which is still a
    // business they belong to.
    usable[0]!;

  const business = activeRow.businesses!;

  // Venue scope, so venue-scoped permissions evaluate correctly inside the console.
  const { data: venueRows, error: venueError } = await supabase
    .from('member_venues')
    .select('venue_id')
    .eq('business_id', business.id)
    .eq('user_id', user.id);

  if (venueError) {
    // Fail closed. An unreadable venue list must not become "all venues".
    console.error('[console] venue lookup failed', { code: venueError.code });
    return null;
  }

  /*
   * Station scope (client decision 2026-12-24): which preparation stations this person
   * works. A bartender is assigned to Bar, a cook to Kitchen, and the board shows them
   * only their station's tickets.
   */
  const { data: stationRows, error: stationError } = await supabase
    .from('member_stations')
    .select('station_id')
    .eq('business_id', business.id)
    .eq('user_id', user.id);

  if (stationError) {
    // Fail closed: an unreadable station list must not become "all stations".
    console.error('[console] station lookup failed', { code: stationError.code });
    return null;
  }

  /*
   * Per-member permission overrides (client decision 2026-12-24): the role is the base,
   * and these rows add or remove individual permissions for this one person.
   */
  const { data: overrideRows, error: overrideError } = await supabase
    .from('member_permission_overrides')
    .select('permission, granted')
    .eq('business_id', business.id)
    .eq('user_id', user.id);

  if (overrideError) {
    // Fail closed: an unreadable override list must not silently drop a removal.
    console.error('[console] permission override lookup failed', { code: overrideError.code });
    return null;
  }

  const rolePermissions = (activeRow.roles?.role_permissions ?? []).map((p) => p.permission);
  const permissions = effectivePermissions(
    rolePermissions,
    (overrideRows ?? []).map((row) => ({
      permission: row.permission as string,
      granted: row.granted as boolean,
    })),
    activeRow.is_owner,
  );

  const actor = buildActor(
    {
      userId: user.id,
      businessId: business.id,
      roleId: activeRow.role_id,
      permissions: [...permissions],
      venueIds: (venueRows ?? []).map((r) => r.venue_id as string),
      stationIds: (stationRows ?? []).map((r) => r.station_id as string),
      isOwner: activeRow.is_owner,
      isPlatformAdmin: false,
    },
    isPermission,
  );

  return { actor, business, memberships, email: user.email ?? null };
}
