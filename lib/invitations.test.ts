import { describe, expect, it } from 'vitest';
import {
  INVITATION_TTL_DAYS,
  TOKEN_BYTES,
  buildInvitationUrl,
  checkUsability,
  detectDuplicate,
  expiresAt,
  generateInvitationToken,
  hashInvitationToken,
  isWellFormedToken,
  validateInvitation,
  validateInvitee,
} from './invitations';
import { NEW_ROLE_OPTION, wantsNewRole } from './roles';

/**
 * Invitation tokens are bearer credentials: whoever holds one can join a business.
 * These tests are therefore about unpredictability, single use and expiry, not just
 * about parsing.
 */

const ROLE = '11111111-1111-1111-1111-111111111111';

describe('invitation tokens — unpredictability', () => {
  it('generates a token of the expected entropy', () => {
    const { raw } = generateInvitationToken();
    // 32 bytes → 43 base64url chars.
    expect(raw).toHaveLength(43);
    expect(TOKEN_BYTES).toBe(32);
  });

  it('never repeats a token', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i += 1) {
      seen.add(generateInvitationToken().raw);
    }
    // A collision here would mean the generator is not random.
    expect(seen.size).toBe(500);
  });

  it('generates base64url only, so it survives a URL unescaped', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateInvitationToken().raw).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it('hashes to a 64-character hex digest, matching the DB constraint', () => {
    const { hash } = generateInvitationToken();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toHaveLength(64);
  });

  it('is deterministic: the same token hashes the same way', () => {
    const { raw } = generateInvitationToken();
    expect(hashInvitationToken(raw)).toBe(hashInvitationToken(raw));
  });

  it('produces a different hash for every token', () => {
    const a = generateInvitationToken();
    const b = generateInvitationToken();
    expect(a.hash).not.toBe(b.hash);
  });

  it('accepts a well-formed token and rejects malformed ones', () => {
    expect(isWellFormedToken(generateInvitationToken().raw)).toBe(true);
    for (const bad of ['', 'short', 'x'.repeat(44), 'has spaces in it', 'x'.repeat(42) + '!']) {
      expect(isWellFormedToken(bad), bad).toBe(false);
    }
  });
});

describe('invitation validation', () => {
  it('accepts a valid invitation', () => {
    const result = validateInvitation({
      email: 'waiter@zema.ng',
      displayName: 'Ada',
      roleId: ROLE,
    });
    expect(result.valid).toBe(true);
  });

  it('normalises the email to lowercase, which is what gets stored', () => {
    const result = validateInvitation({
      email: '  Waiter@ZEMA.ng  ',
      displayName: 'Ada',
      roleId: ROLE,
    });
    // The DB has a check constraint requiring lowercase; normalising here means the
    // constraint is never the thing that fails.
    expect(result.email).toBe('waiter@zema.ng');
  });

  it('rejects an empty or malformed email', () => {
    for (const email of ['', 'no-at-sign', 'a@b', 'a@@b.com', 'spaces in@email.com']) {
      const result = validateInvitation({ email, displayName: 'Ada', roleId: ROLE });
      expect(result.valid, email).toBe(false);
      expect(result.errors['email']).toBeTruthy();
    }
  });

  it('requires a name, because it is what staff see on the board', () => {
    const result = validateInvitation({ email: 'a@b.com', displayName: '   ', roleId: ROLE });
    expect(result.valid).toBe(false);
    expect(result.errors['displayName']).toBeTruthy();
  });

  it('requires a valid role id', () => {
    const result = validateInvitation({ email: 'a@b.com', displayName: 'Ada', roleId: 'manager' });
    expect(result.valid).toBe(false);
    expect(result.errors['roleId']).toBeTruthy();
  });

  it('reports every problem at once', () => {
    const result = validateInvitation({ email: 'bad', displayName: '', roleId: 'nope' });
    expect(Object.keys(result.errors)).toHaveLength(3);
  });
});

describe('invitee validation (shared with the new-role path)', () => {
  it('accepts a valid email and name and normalises the email', () => {
    const result = validateInvitee({ email: '  Ada@Example.COM ', displayName: 'Ada' });
    expect(result.valid).toBe(true);
    expect(result.email).toBe('ada@example.com');
  });

  it('reports the same email and name errors the full validator does', () => {
    const split = validateInvitee({ email: 'bad', displayName: '  ' });
    const full = validateInvitation({ email: 'bad', displayName: '  ', roleId: ROLE });
    expect(split.errors).toEqual({ email: full.errors['email'], displayName: full.errors['displayName'] });
    expect(split.valid).toBe(false);
  });
});

describe('new-role sentinel', () => {
  it('is recognised as the create-a-role choice', () => {
    expect(wantsNewRole(NEW_ROLE_OPTION)).toBe(true);
  });

  it('is not a UUID, so it can never collide with a real role id', () => {
    expect(NEW_ROLE_OPTION).not.toMatch(/^[0-9a-f-]{36}$/i);
    expect(wantsNewRole(ROLE)).toBe(false);
    expect(wantsNewRole('')).toBe(false);
  });
});

describe('expiry', () => {
  it('expires in exactly seven days', () => {
    const from = new Date('2026-12-13T10:00:00.000Z');
    const expiry = new Date(expiresAt(from));
    const days = (expiry.getTime() - from.getTime()) / (1000 * 60 * 60 * 24);
    expect(days).toBe(INVITATION_TTL_DAYS);
  });
});

describe('usability', () => {
  const future = new Date(Date.now() + 1000 * 60 * 60).toISOString();
  const past = new Date(Date.now() - 1000).toISOString();

  it('a pending, unexpired invitation is usable', () => {
    expect(checkUsability({ status: 'pending', expiresAt: future })).toBe('usable');
  });

  it('an accepted invitation is not usable again', () => {
    expect(checkUsability({ status: 'accepted', expiresAt: future })).toBe('already_accepted');
  });

  it('a revoked invitation is not usable', () => {
    expect(checkUsability({ status: 'revoked', expiresAt: future })).toBe('revoked');
  });

  it('an expired invitation is not usable', () => {
    expect(checkUsability({ status: 'pending', expiresAt: past })).toBe('expired');
  });

  it('computes expiry rather than trusting the status column', () => {
    /*
     * An invitation past its expiry is unusable even if no cleanup job has run and
     * status still says 'pending'. Depending on a cron job for a security property
     * means the property is only true while the job is healthy.
     */
    expect(checkUsability({ status: 'pending', expiresAt: past })).toBe('expired');
  });

  it('treats an unparseable expiry as expired, failing closed', () => {
    expect(checkUsability({ status: 'pending', expiresAt: 'not-a-date' })).toBe('expired');
  });

  it('treats exactly-now as expired, not usable', () => {
    const now = new Date('2026-12-13T10:00:00.000Z');
    expect(checkUsability({ status: 'pending', expiresAt: now.toISOString() }, now)).toBe('expired');
  });
});

describe('invitation URL', () => {
  it('puts the token in the query string, not the path', () => {
    // A path segment becomes a distinct URL in access logs and history; a query
    // parameter is not logged anywhere in this app.
    const url = buildInvitationUrl('abc123', 'https://order.vhm.ng');
    expect(url).toBe('https://order.vhm.ng/invite?token=abc123');
    expect(url).not.toContain('/invite/abc123');
  });

  it('does not double up slashes on a base URL with a trailing slash', () => {
    expect(buildInvitationUrl('t', 'https://order.vhm.ng/')).toBe('https://order.vhm.ng/invite?token=t');
  });

  it('encodes the token so unusual characters cannot break the URL', () => {
    expect(buildInvitationUrl('a+b/c=', 'https://x.test')).toContain('token=a%2Bb%2Fc%3D');
  });
});

describe('duplicate detection', () => {
  it('flags an outstanding invitation for the same email', () => {
    expect(
      detectDuplicate('ada@zema.ng', [], [{ email: 'ada@zema.ng' }]),
    ).toBe('already_invited');
  });

  it('flags an existing active member', () => {
    expect(
      detectDuplicate('ada@zema.ng', [{ email: 'ada@zema.ng', status: 'active' }], []),
    ).toBe('already_member');
  });

  it('compares case-insensitively', () => {
    expect(
      detectDuplicate('ADA@ZEMA.NG', [{ email: 'ada@zema.ng', status: 'active' }], []),
    ).toBe('already_member');
  });

  it('does not flag a disabled former member, who may be re-invited', () => {
    expect(
      detectDuplicate('ada@zema.ng', [{ email: 'ada@zema.ng', status: 'disabled' }], []),
    ).toBe('none');
  });

  it('does not flag a different email', () => {
    expect(detectDuplicate('new@zema.ng', [{ email: 'ada@zema.ng', status: 'active' }], [])).toBe(
      'none',
    );
  });

  it('prefers the invitation reason when both are true', () => {
    // Both true is unusual but the more specific, more recent fact is the invitation.
    expect(
      detectDuplicate('ada@zema.ng', [{ email: 'ada@zema.ng', status: 'active' }], [
        { email: 'ada@zema.ng' },
      ]),
    ).toBe('already_invited');
  });
});
