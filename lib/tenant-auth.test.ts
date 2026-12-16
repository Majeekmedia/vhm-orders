import { describe, expect, it } from 'vitest';
import { resolvePath } from './tenant';

describe('auth surface routing', () => {
  it('routes /login as an auth surface, not a tenant', () => {
    const result = resolvePath('/login');
    expect(result.kind).toBe('auth');
    expect(result.slug).toBeUndefined();
  });

  it('routes /logout and /auth as auth surfaces', () => {
    expect(resolvePath('/logout').kind).toBe('auth');
    expect(resolvePath('/auth').kind).toBe('auth');
  });

  it('routes the MFA enrolment page under the platform surface', () => {
    // `/admin/mfa/enrol` must be reachable: it is where an admin with no factor
    // goes, and 404-ing it would lock them out of enrolling permanently.
    const result = resolvePath('/admin/mfa/enrol');
    expect(result.kind).toBe('platform');
    expect(result.rest).toBe('/mfa/enrol');
  });

  it('routes the MFA challenge page under the platform surface', () => {
    const result = resolvePath('/admin/mfa/challenge');
    expect(result.kind).toBe('platform');
    expect(result.rest).toBe('/mfa/challenge');
  });

  it('does not let a tenant claim the auth names', () => {
    // `login` is reserved as a slug as well, so no business can occupy the path.
    for (const name of ['login', 'logout', 'auth', 'signup']) {
      expect(resolvePath(`/${name}`).kind).not.toBe('tenant');
    }
  });

  it('routes the public signup page on the auth surface (FR-005)', () => {
    expect(resolvePath('/signup').kind).toBe('auth');
  });

  it('does not let a tenant claim an admin subpath', () => {
    for (const path of ['/admin/mfa/enrol', '/admin/businesses', '/admin/x/y/z']) {
      expect(resolvePath(path).kind).toBe('platform');
    }
  });
});
