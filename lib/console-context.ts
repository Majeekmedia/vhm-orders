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
import { getServiceClient } from './supabase';
import { getSignedInUser } from './auth';
import { buildActor, type Actor } from './policy';
import { isPermission } from './permissions';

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
 */
export async function getConsoleContext(): Promise<ConsoleContext | null> {
  const user = await getSignedInUser();
  if (!user) return null;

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

  const actor = buildActor(
    {
      userId: user.id,
      businessId: business.id,
      roleId: activeRow.role_id,
      permissions: (activeRow.roles?.role_permissions ?? []).map((p) => p.permission),
      venueIds: (venueRows ?? []).map((r) => r.venue_id as string),
      isOwner: activeRow.is_owner,
      isPlatformAdmin: false,
    },
    isPermission,
  );

  return { actor, business, memberships };
}
