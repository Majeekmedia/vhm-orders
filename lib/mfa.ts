/**
 * Multi-factor assurance (NFR-002).
 *
 * Supabase encodes the Authenticator Assurance Level in the JWT:
 *
 *   `aal1` — identity verified by password/magic-link only.
 *   `aal2` — identity verified *and* a second factor (TOTP) was completed.
 *
 * The platform console requires `aal2` for a platform admin. That requirement is
 * enforced in three places, and all three are needed:
 *
 *   1. Here, so a page can refuse to render.
 *   2. `lib/policy.ts`-adjacent guards on every server action.
 *   3. A **restrictive RLS policy** on the sensitive tables, so a forgotten check in
 *      application code is not the only thing standing between a stolen password
 *      and the platform.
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
