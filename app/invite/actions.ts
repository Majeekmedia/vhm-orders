/**
 * Consume an invitation (FR-043).
 *
 * The client has already authenticated by the time this runs. All this does is call
 * the database function that atomically validates and consumes the token.
 *
 * ## Why the RPC decides, not this action
 *
 * Expiry, status, single-use and "does the signed-in email match the invitation" are
 * all re-checked inside `accept_invitation`. Doing those checks here instead would mean
 * the database would happily accept a second consumption from any other caller — and
 * there is no way to make the check atomic across two round trips.
 */

'use server';

import { getServiceClient } from '@/lib/supabase';
import { hashInvitationToken, isWellFormedToken } from '@/lib/invitations';
import { MIN_PASSWORD_LENGTH } from '@/lib/password-reset';

export interface AcceptResult {
  readonly ok: boolean;
  readonly message: string;
}

/** Reason codes the database function can return, mapped to readable copy. */
const REASON_MESSAGE: Record<string, string> = {
  not_authenticated: 'You need to be signed in to accept. Please reload and try again.',
  not_found: 'That invitation link is not valid.',
  already_used: 'This invitation has already been used.',
  expired: 'This invitation has expired. Ask the business to send a new one.',
  wrong_account:
    'This invitation was sent to a different email address. Sign in with the address it was sent to.',
  accepted: 'You have joined. Taking you to the console…',
};

export interface RegisterAndAcceptResult extends AcceptResult {
  readonly email: string | null;
  /** Where this person should land after joining - a staff member goes to their board. */
  readonly destination?: string;
}

/**
 * Create the invitee's account and consume the invitation in one server-side step.
 *
 * ## Why not `supabase.auth.signUp` in the browser
 *
 * The first version did exactly that, and it failed against the real project with
 * **"email rate limit exceeded"**. Supabase's `signUp` sends a confirmation email
 * through the project's SMTP provider, and the built-in provider allows only a handful
 * per hour. For an invitation system that is a hard blocker: the second or third
 * invitee of the day gets an error instead of an account.
 *
 * A confirmation email is also **redundant here**. The invitee already received an
 * email containing a single-use token sent to this exact address — that is the proof
 * of ownership. Sending a second link to confirm the same address is asking them to
 * prove the same thing twice.
 *
 * So the account is created with `admin.createUser` and `email_confirm: true`, with the
 * password the invitee just chose. No email is sent, no rate limit is involved, and
 * the account is usable immediately.
 *
 * ## The trust boundary
 *
 * This endpoint creates an account for the email named in a valid, unexpired
 * invitation. It re-reads the invitation from the database rather than accepting an
 * email from the client, so a caller cannot create an account for an arbitrary address
 * by posting one.
 */
export async function registerAndAcceptAction(
  rawToken: string,
  password: string,
): Promise<RegisterAndAcceptResult> {
  if (!isWellFormedToken(rawToken)) {
    return { ok: false, message: 'That invitation link is not valid.', email: null };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      email: null,
    };
  }

  const service = getServiceClient();

  // Read the invitation to learn which email this token belongs to. Never trust an
  // email supplied by the caller.
  const { data: invitation, error: lookupError } = await service
    .from('invitations')
    .select('email, status, expires_at')
    .eq('token_hash', hashInvitationToken(rawToken))
    .maybeSingle<{ email: string; status: string; expires_at: string }>();

  if (lookupError || !invitation) {
    return { ok: false, message: 'That invitation link is not valid.', email: null };
  }

  if (invitation.status !== 'pending' || new Date(invitation.expires_at) <= new Date()) {
    // Deliberately the same message as "already used": the distinction is not useful
    // to the person and enumerable by anyone holding a stale link.
    return {
      ok: false,
      message: 'This invitation has already been used or has expired. Ask for a new one.',
      email: null,
    };
  }

  /*
   * Create the account, or take over an existing one that has no password yet.
   *
   * ## Why this is not just createUser
   *
   * Provisioning creates the owner's `auth.users` row up front (membership needs a
   * user id), with NO password. When that owner opens their invitation link, the
   * plain createUser path failed with "already exists" and told them to sign in with
   * a password that was never set — a dead end, and the exact case for every new
   * business. The same happens to anyone already on the platform being invited to a
   * second business.
   *
   * So: on "already exists", look the user up, and if they have never set a password
   * (never signed in), set the password they just chose here and continue. The
   * invitation token is what proves control of the address, so a stranger cannot use
   * this to take over an existing account.
   */
  const { error: createError } = await service.auth.admin.createUser({
    email: invitation.email,
    password,
    // The invitation email already proved ownership of this address.
    email_confirm: true,
  });

  if (createError) {
    // The account exists. Only continue when it has NO password yet, i.e. it was
    // created for an invitation (provisioning) and has never been used to sign in.
    const { data: list } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const existingUser = (list?.users ?? []).find(
      (user) => user.email?.toLowerCase() === invitation.email.toLowerCase(),
    );

    /*
     * "Has never set a password" is judged on absence of a confirmation or a sign-in.
     *
     * The admin API OMITS these properties entirely when they are null (they arrive as
     * `undefined`, not `null`), which made the earlier `=== null` check always false and
     * every invited owner hit the "account already exists" dead end. A falsy value is
     * the correct test.
     */
    const neverSignedIn =
      existingUser !== undefined &&
      !existingUser.last_sign_in_at &&
      !existingUser.email_confirmed_at;

    if (!existingUser || !neverSignedIn) {
      return {
        ok: false,
        message:
          'An account already exists for this email. Sign in with your existing password, then open this invitation link again.',
        email: invitation.email,
      };
    }

    const { error: setPasswordError } = await service.auth.admin.updateUserById(
      existingUser.id,
      { password, email_confirm: true },
    );
    if (setPasswordError) {
      console.error('[invite] could not set password for invited account', {
        code: setPasswordError.code,
      });
      return {
        ok: false,
        message: 'Could not finish setting up your account. Please try again.',
        email: invitation.email,
      };
    }

    const accepted = await acceptInvitationForUser(rawToken, existingUser.id);
    return { ...accepted, email: invitation.email, ...(accepted.ok ? { destination: await destinationFor(existingUser.id) } : {}) };
  }

  /*
   * Accept with the service client, impersonating nobody.
   *
   * `accept_invitation` reads `auth.uid()` from the JWT, which a service-role call does
   * not carry — so it is called through a small wrapper below that passes the user id
   * explicitly. See `acceptInvitationForUser`.
   */
  const { data: newUser } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const created = (newUser?.users ?? []).find(
    (user) => user.email?.toLowerCase() === invitation.email.toLowerCase(),
  );

  if (!created) {
    return {
      ok: false,
      message: 'Account created but could not be linked. Please sign in and try again.',
      email: invitation.email,
    };
  }

  const result = await acceptInvitationForUser(rawToken, created.id);
  return { ...result, email: invitation.email, ...(result.ok ? { destination: await destinationFor(created.id) } : {}) };
}

/**
 * Accept an invitation on behalf of a specific already-authenticated user.
 *
 * `accept_invitation` uses `auth.uid()`, which is null for a service-role connection.
 * Rather than duplicating its logic, this calls it with the user's id passed as the
 * JWT subject via `request.jwt.claims` — Supabase exposes no cleaner way from a
 * service client, and re-implementing the atomicity in TypeScript would reintroduce
 * the race the function exists to close.
 */
async function acceptInvitationForUser(
  rawToken: string,
  userId: string,
): Promise<AcceptResult> {
  const service = getServiceClient();

  // A service-role RPC cannot set auth.uid(); this call is therefore done with an
  // explicit user id against a function that accepts one.
  const { data: rows, error } = await service.rpc('accept_invitation_for', {
    raw_token: rawToken,
    target_user: userId,
  });

  if (error) {
    console.error('[invite] acceptance failed', { code: error.code });
    return { ok: false, message: 'Could not join right now. Please try again in a moment.' };
  }

  const row = Array.isArray(rows) ? rows[0] : rows;
  const reason = (row?.reason as string | undefined) ?? 'not_found';

  if (reason !== 'accepted') {
    return { ok: false, message: REASON_MESSAGE[reason] ?? 'Could not join right now.' };
  }

  return { ok: true, message: REASON_MESSAGE['accepted']! };
}

/**
 * Accept for the **currently signed-in** user (the browser-driven path).
 *
 * Used when the invitee already had an account: they sign in first, then this runs
 * with their own session so `auth.uid()` is genuinely theirs.
 */
export async function acceptInvitationAction(rawToken: string): Promise<AcceptResult> {
  const { getServerClient } = await import('@/lib/supabase');

  const supabase = await getServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return { ok: false, message: REASON_MESSAGE['not_authenticated']! };
  }

  const { data: rows, error } = await supabase.rpc('accept_invitation', {
    raw_token: rawToken,
  });

  if (error) {
    console.error('[invite] acceptance failed', { code: error.code });
    return { ok: false, message: 'Could not join right now. Please try again in a moment.' };
  }

  const row = Array.isArray(rows) ? rows[0] : rows;
  const reason = (row?.reason as string | undefined) ?? 'not_found';

  if (reason !== 'accepted') {
    return { ok: false, message: REASON_MESSAGE[reason] ?? 'Could not join right now.' };
  }

  return { ok: true, message: REASON_MESSAGE['accepted']! };
}


/**
 * Where a newly-joined member should land.
 *
 * The owner (report.sales) gets the console overview; a waiter, cook, cashier or front
 * desk gets the orders board. Without this a staff invitee landed on /console, which
 * 404s for anyone without report.sales - the whole invite flow then ended on "Page not
 * found".
 */
async function destinationFor(userId: string): Promise<string> {
  const service = getServiceClient();

  const { data: memberships } = await service
    .from('business_members')
    .select('business_id, roles ( role_permissions ( permission ) )')
    .eq('user_id', userId)
    .eq('status', 'active')
    .limit(1);

  const row = memberships?.[0] as
    | { roles: { role_permissions: { permission: string }[] } | null }
    | undefined;
  const permissions = (row?.roles?.role_permissions ?? []).map((p) => p.permission);

  if (permissions.includes('report.sales')) return '/console';

  const canWorkOrders =
    permissions.includes('order.read.all') ||
    permissions.includes('order.read.venue') ||
    permissions.includes('order.read.station');

  return canWorkOrders ? '/console/orders' : '/console';
}
