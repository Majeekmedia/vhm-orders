import { describe, expect, it } from 'vitest';
import {
  consoleMfaRequired,
  isAssuranceSatisfied,
  isConsoleMfaAllowedPath,
  mfaApplies,
  satisfiesAal2,
  verifiedTotpFactors,
  type AssuranceState,
} from './mfa';

/**
 * Admin MFA is opt-in (client decision 2026-12-24): a platform admin who has NOT
 * enrolled a factor is let in; once a factor exists the challenge is mandatory.
 * These tests pin that rule so it cannot drift back to "always required".
 */
describe('mfa - opt-in enforcement', () => {
  const unenrolled: AssuranceState = {
    currentLevel: 'aal1',
    nextLevel: 'aal1',
    needsChallenge: false,
    needsEnrolment: true,
  };

  const enrolledNotChallenged: AssuranceState = {
    currentLevel: 'aal1',
    nextLevel: 'aal2',
    needsChallenge: true,
    needsEnrolment: false,
  };

  const enrolledChallenged: AssuranceState = {
    currentLevel: 'aal2',
    nextLevel: 'aal2',
    needsChallenge: false,
    needsEnrolment: false,
  };

  it('an admin with no factor is not blocked - MFA is optional', () => {
    expect(mfaApplies(unenrolled)).toBe(false);
    expect(isAssuranceSatisfied(unenrolled)).toBe(true);
    // satisfiesAal2 itself stays a plain aal2 check (used by the payouts gate).
    expect(satisfiesAal2(unenrolled)).toBe(false);
  });

  it('an admin who enrolled but has not challenged is blocked', () => {
    expect(mfaApplies(enrolledNotChallenged)).toBe(true);
    expect(isAssuranceSatisfied(enrolledNotChallenged)).toBe(false);
  });

  it('an admin who enrolled and completed the challenge is allowed', () => {
    expect(mfaApplies(enrolledChallenged)).toBe(true);
    expect(isAssuranceSatisfied(enrolledChallenged)).toBe(true);
  });
});

/**
 * Console two-factor for owner and staff accounts (client decision 2026-12-27).
 *
 * Same opt-in rule as the admin: off until the person turns it on, required from then
 * on. These pin that "off by default" cannot quietly become "always required", and
 * that the challenge page stays reachable while a factor is pending.
 */
describe('console two-factor gate', () => {
  const noFactor: AssuranceState = {
    currentLevel: 'aal1',
    nextLevel: 'aal1',
    needsChallenge: false,
    needsEnrolment: true,
  };
  const pending: AssuranceState = {
    currentLevel: 'aal1',
    nextLevel: 'aal2',
    needsChallenge: true,
    needsEnrolment: false,
  };
  const done: AssuranceState = {
    currentLevel: 'aal2',
    nextLevel: 'aal2',
    needsChallenge: false,
    needsEnrolment: false,
  };

  it('does not require a second factor when the account has never enabled it', () => {
    expect(consoleMfaRequired(noFactor)).toBe(false);
  });

  it('requires the challenge once a factor exists but this session has not proved it', () => {
    expect(consoleMfaRequired(pending)).toBe(true);
  });

  it('lets an aal2 session through', () => {
    expect(consoleMfaRequired(done)).toBe(false);
  });

  it('keeps only the challenge and the security page reachable while pending', () => {
    expect(isConsoleMfaAllowedPath('/console/mfa/challenge')).toBe(true);
    expect(isConsoleMfaAllowedPath('/console/security')).toBe(true);
    // Query string and trailing slash must not turn a denied page into an allowed one.
    expect(isConsoleMfaAllowedPath('/console/mfa/challenge?x=1')).toBe(true);
    expect(isConsoleMfaAllowedPath('/console/security/')).toBe(true);
    expect(isConsoleMfaAllowedPath('/console/orders')).toBe(false);
    expect(isConsoleMfaAllowedPath('/console/orders?from=/console/security')).toBe(false);
    expect(isConsoleMfaAllowedPath('/console')).toBe(false);
    expect(isConsoleMfaAllowedPath('')).toBe(false);
    expect(isConsoleMfaAllowedPath(null)).toBe(false);
  });

  it('counts only verified TOTP factors (a half-finished enrolment is not "on")', () => {
    expect(
      verifiedTotpFactors([
        { id: 'a', status: 'unverified', factor_type: 'totp' },
        { id: 'b', status: 'verified', factor_type: 'totp' },
        { id: 'c', status: 'verified', factor_type: 'phone' },
      ]),
    ).toEqual([{ id: 'b', createdAt: '' }]);
    expect(verifiedTotpFactors(undefined)).toEqual([]);
    expect(verifiedTotpFactors(null)).toEqual([]);
  });
});
