import { describe, expect, it } from 'vitest';
import {
  VERIFY_TTL_HOURS,
  buildVerifyUrl,
  checkVerifyUsability,
  generateVerifyToken,
  hashVerifyToken,
  isWellFormedVerifyToken,
  verifyExpiresAt,
} from './email-verification';

describe('verification tokens', () => {
  it('generates a well-formed token whose hash matches the stored one', () => {
    const token = generateVerifyToken();
    expect(isWellFormedVerifyToken(token.raw)).toBe(true);
    expect(token.hash).toBe(hashVerifyToken(token.raw));
    expect(token.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects malformed tokens', () => {
    expect(isWellFormedVerifyToken('short')).toBe(false);
    expect(isWellFormedVerifyToken('x'.repeat(43))).toBe(true);
  });

  it('expires after the configured hours', () => {
    const from = new Date('2026-12-24T12:00:00.000Z');
    const expiry = new Date(verifyExpiresAt(from));
    expect(expiry.getTime() - from.getTime()).toBe(VERIFY_TTL_HOURS * 60 * 60 * 1000);
  });
});

describe('checkVerifyUsability', () => {
  const now = new Date('2026-12-24T19:00:00.000Z');

  it('is usable when unused and in the future', () => {
    expect(checkVerifyUsability({ usedAt: null, expiresAt: '2026-12-25T19:00:00.000Z' }, now)).toBe('usable');
  });

  it('is used once consumed (single use)', () => {
    expect(
      checkVerifyUsability({ usedAt: '2026-12-24T18:00:00.000Z', expiresAt: '2026-12-25T19:00:00.000Z' }, now),
    ).toBe('used');
  });

  it('is expired past its time', () => {
    expect(checkVerifyUsability({ usedAt: null, expiresAt: '2026-12-24T18:00:00.000Z' }, now)).toBe('expired');
  });

  it('fails closed on an unreadable expiry', () => {
    expect(checkVerifyUsability({ usedAt: null, expiresAt: 'not-a-date' }, now)).toBe('invalid');
  });
});

describe('buildVerifyUrl', () => {
  it('points at the account verify route', () => {
    expect(buildVerifyUrl('abc', 'https://order.vhm.ng')).toBe('https://order.vhm.ng/account/verify?token=abc');
    expect(buildVerifyUrl('abc', 'https://order.vhm.ng/')).toBe('https://order.vhm.ng/account/verify?token=abc');
  });
});
