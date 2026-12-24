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
