import { describe, expect, it } from 'vitest';
import { isAssuranceSatisfied, mfaApplies, satisfiesAal2, type AssuranceState } from './mfa';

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
