/**
 * Where a signed-in user belongs.
 *
 * ## Why this is one module
 *
 * It was duplicated, and the copies disagreed. `app/login/actions.ts` had the careful
 * version (owner → `/console`, admin → `/admin`), while `app/login/page.tsx` still had
 * the original `redirect('/admin')`. The result: signing in sent you to `/console`, but
 * *visiting* `/login` while signed in sent you to `/admin` — and `/admin` requires MFA,
 * so an admin who also owns a business was thrown at the enrolment screen and could not
 * reach their own console at all.
 *
 * Two copies of a routing decision is two chances to disagree, so there is now one.
 *
 * ## The rule
 *
 *   owns a business   → `/console`  (they came to run their business)
 *   platform admin    → `/admin`    (MFA is then asked for deliberately)
 *   neither           → `/console`  (renders "no business linked", which explains)
 *
 * A business owner who is also a platform admin goes to `/console` first. The platform
 * console is reachable from there by navigation, and that is the right moment for the
 * second factor to be requested — not as a surprise on the first click after sign-in.
 */

import { getServiceClient } from './supabase';

export type LandingPage = '/console' | '/admin' | '/account';

/**
 * Decide the landing page for a **verified** user id.
 *
 * Takes an id rather than reading the session, so the caller controls how identity was
 * established and this stays a pure database question with no auth of its own.
 *
 * The third case (customer) is the customer account's door (2026-12-24): a signed-in
 * user with no business membership and no admin row, but a `customers` row linked to
 * them, belongs on `/account`. Before that they fell through to `/console` and saw
 * "no business linked" - a dead end for anyone who only ever ordered as a customer.
 *
 * Precedence is deliberate: a business member goes to their console even if they also
 * have a `customers` row (an owner who also orders at their own venue), and a platform
 * admin goes to `/admin` before either.
 */
export async function resolveLandingPageFor(userId: string): Promise<LandingPage> {
  // Service client: RLS would hide the rows needed to make this decision — an
  // unenrolled admin, for instance, cannot read their own membership yet.
  const admin = getServiceClient();

  const [{ data: platformAdmin }, { data: membership }] = await Promise.all([
    admin.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    admin
      .from('business_members')
      .select('business_id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle(),
  ]);

  if (membership !== null) return '/console';

  if (platformAdmin !== null) return '/admin';

  // No business, no admin: a customer account lands on its own dashboard. A user with
  // none of the three falls back to `/console`, which explains there is no business.
  const { data: customer } = await admin
    .from('customers')
    .select('id')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();

  if (customer !== null) return '/account';

  return '/console';
}
