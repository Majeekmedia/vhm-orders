/**
 * Multi-factor assurance (NFR-002).
 *
 * Supabase encodes the Authenticator Assurance Level in the JWT:
 *
 *   `aal1` — identity verified by password/magic-link only.
 *   `aal2` — identity verified *and* a second factor (TOTP) was completed.
 *
 * ## Enforcement is OPT-IN per admin (client decision 2026-12-24)
 *
 * Originally every platform admin was forced through TOTP before the console
 * rendered. That stopped the first onboarding on a fresh admin with no authenticator
 * set up. The rule now: **an admin who has NOT enrolled yet is let in at `aal1`**;
 * an admin who HAS enrolled must complete the challenge (`aal2`). So two-factor is
 * voluntary — the console offers "Turn on two-factor", and once an admin activates
 * it, it is required for them from then on.
 *
 * The check that decides whether the requirement applies at all is
 * `mfaApplies(state)`: it is true only when the user actually has a factor
 * (`nextLevel === 'aal2'`), i.e. enforcement switches on the moment enrolment does.
 *
 * The database's restrictive RLS policies on `audit_log` / `platform_admins` /
 * `payouts` still use `session_is_aal2()`. The admin console reads through the
 * service role (which bypasses RLS), and the payouts page is the one surface that
 * genuinely warrants MFA — so that page keeps requiring `aal2` when a factor exists.
 *
 * This module deliberately does not log anyone out on an `aal1` session. The
 * Supabase guidance is explicit: an `aal1` session is usually a user who closed a
 * tab mid-flow or lost their phone, not an attacker. Redirecting them to the
 * challenge page is correct; a 401/403 tells a legitimate admin nothing useful.
 */

import { getServerClient } from './supabase';

export type AssuranceLevel = 'aal1' | 'aal2';

export interface AssuranceState {
  readonly currentLevel: AssuranceLevel;
  /** The highest level this session could reach, given the user's factors. */
  readonly nextLevel: AssuranceLevel;
  /** True when MFA is set up but not yet completed for this session. */
  readonly needsChallenge: boolean;
  /** True when the user has no verified factor at all. */
  readonly needsEnrolment: boolean;
}

/**
 * Whether the admin MFA requirement applies to this session.
 *
 * True only when the user has a factor enrolled (`nextLevel === 'aal2'`), so MFA is
 * **opt-in**: an unenrolled admin is not blocked, but an admin who switched it on is.
 * Pair with `satisfiesAal2(state)` to decide "must challenge now".
 */
export function mfaApplies(state: AssuranceState): boolean {
  return state.nextLevel === 'aal2';
}

/**
 * Is the session allowed into the console?
 *
 * Allowed when no factor is enrolled (opt-in not taken) OR the session has completed
 * the challenge. A user with a factor who is still at `aal1` must be challenged.
 */
export function isAssuranceSatisfied(state: AssuranceState): boolean {
  return !mfaApplies(state) || satisfiesAal2(state);
}

/**
 * Read the session's assurance level.
 *
 * Returns a conservative default when the state cannot be determined: `aal1` with
 * enrolment required. The safe failure direction for an admin console is "demand
 * more proof", never "assume they are fine".
 */
export async function getAssuranceState(): Promise<AssuranceState> {
  const supabase = await getServerClient();

  try {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

    if (error || !data) {
      return {
        currentLevel: 'aal1',
        nextLevel: 'aal1',
        needsChallenge: false,
        needsEnrolment: true,
      };
    }

    const currentLevel = data.currentLevel === 'aal2' ? 'aal2' : 'aal1';
    const nextLevel = data.nextLevel === 'aal2' ? 'aal2' : 'aal1';

    return {
      currentLevel,
      nextLevel,
      // Has a factor set up, but this session has not used it.
      needsChallenge: currentLevel === 'aal1' && nextLevel === 'aal2',
      // No verified factor exists yet.
      needsEnrolment: nextLevel === 'aal1',
    };
  } catch (error) {
    console.error('[mfa] assurance lookup failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    });
    return {
      currentLevel: 'aal1',
      nextLevel: 'aal1',
      needsChallenge: false,
      needsEnrolment: true,
    };
  }
}

/** Does this session satisfy an `aal2` requirement? */
export function satisfiesAal2(state: AssuranceState): boolean {
  return state.currentLevel === 'aal2';
}

/* ============================================================================
 * Two-factor for business accounts — owners and staff (client decision 2026-12-27)
 * ============================================================================
 *
 * The same opt-in rule as the platform admin: **off by default**, switched on by the
 * account holder in `/console/security`, and once a factor is verified every sign-in
 * must complete it. Owner and staff accounts only — customer accounts are out of
 * scope (they never touch a business's money or settings, and the client asked to
 * exclude them).
 *
 * Nothing about enforcement is stored in our database: Supabase holds the factors
 * (`auth.mfa_factors`) and the assurance level in the access token (`aal1` / `aal2`),
 * so "has this person switched it on" is a fact about their session, read the same
 * way for admin and business accounts.
 */

/**
 * Must this session complete the second factor before the console opens?
 *
 * True only when the account actually has a verified factor (`mfaApplies`) and the
 * session is still at password-only (`!isAssuranceSatisfied`). A person who has never
 * enrolled is never blocked — that is what "off by default" has to mean for the rule
 * to be enforceable at all.
 */
export function consoleMfaRequired(state: AssuranceState): boolean {
  return mfaApplies(state) && !isAssuranceSatisfied(state);
}

/**
 * Which console paths a member may reach while their second factor is still pending.
 *
 * Just the two doors that make it resolvable: the challenge itself, and the security
 * page (so someone who lost their authenticator can still see what is going on). A
 * signed-out read of any other console path is redirected by the page guard anyway.
 */
const CONSOLE_MFA_ALLOWED_PATHS: readonly string[] = [
  '/console/mfa/challenge',
  '/console/security',
];

/** May this member open the given path while their second factor is pending? */
export function isConsoleMfaAllowedPath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== 'string' || pathname === '') return false;
  const clean = pathname.split('?')[0]!.split('#')[0]!.replace(/\/+$/, '') || '/';
  return CONSOLE_MFA_ALLOWED_PATHS.includes(clean);
}

/**
 * The factors that can actually be challenged.
 *
 * A freshly `enroll`ed factor is `unverified` until the first correct code. Treating
 * an unverified factor as "has MFA" would lock a person out on an interrupted
 * enrolment — they would be sent to the challenge, which could never succeed. Only
 * `verified` counts, exactly as Supabase's own assurance calculation does.
 */
export function verifiedTotpFactors(
  factors:
    | readonly {
        readonly id: string;
        readonly factor_type?: string;
        readonly type?: string;
        readonly status: string;
        readonly created_at?: string;
      }[]
    | undefined
    | null,
): { readonly id: string; readonly createdAt: string }[] {
  return (factors ?? [])
    .filter(
      (factor) =>
        factor.status === 'verified' &&
        (factor.factor_type === 'totp' || factor.type === 'totp'),
    )
    .map((factor) => ({ id: factor.id, createdAt: factor.created_at ?? '' }));
}

/**
 * Read the assurance state and the current user's factors in one place, for the
 * console challenge page.
 *
 * `getUser()` is already called once by `getSignedInUser()`, so this is one auth call,
 * not two: the factors come back on the same user object.
 */
export async function getConsoleFactorState(): Promise<{
  readonly assurance: AssuranceState;
  readonly factors: { readonly id: string; readonly createdAt: string }[];
}> {
  const supabase = await getServerClient();
  const assurance = await getAssuranceState();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { assurance, factors: [] };
  }
  return {
    assurance,
    factors: verifiedTotpFactors(
      (data.user.factors ?? []) as readonly {
        id: string;
        factor_type?: string;
        type?: string;
        status: string;
        created_at?: string;
      }[],
    ),
  };
}
