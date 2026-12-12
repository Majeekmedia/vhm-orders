import { beforeEach, describe, expect, it } from 'vitest';
import {
  __resetRateLimitForTests,
  clearAttempts,
  isRateLimited,
  recordFailedAttempt,
} from './rate-limit';

const EMAIL = 'owner@zema.ng';
const IP = '203.0.113.7';

beforeEach(() => {
  __resetRateLimitForTests();
});

describe('rate limiting', () => {
  it('does not limit a first attempt', async () => {
    expect((await isRateLimited(EMAIL, IP)).limited).toBe(false);
  });

  it('limits an email after 10 failed attempts', async () => {
    for (let i = 0; i < 10; i += 1) {
      await recordFailedAttempt(EMAIL, IP);
    }
    const result = await isRateLimited(EMAIL, IP);
    expect(result.limited).toBe(true);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('does not limit a different email on the same IP at that point', async () => {
    // The IP counter is higher (30), so one email being blocked must not block
    // everyone else sharing that address.
    for (let i = 0; i < 10; i += 1) {
      await recordFailedAttempt(EMAIL, IP);
    }
    expect((await isRateLimited('other@zema.ng', IP)).limited).toBe(false);
  });

  it('limits an IP after 30 failed attempts even across many emails', async () => {
    // Credential stuffing uses one email per attempt, so an email-only limit is
    // trivially defeated. This is why the IP counter exists.
    for (let i = 0; i < 30; i += 1) {
      await recordFailedAttempt(`victim${i}@example.com`, IP);
    }
    const result = await isRateLimited('fresh@example.com', IP);
    expect(result.limited).toBe(true);
  });

  it('clears both counters after a successful sign-in', async () => {
    for (let i = 0; i < 10; i += 1) {
      await recordFailedAttempt(EMAIL, IP);
    }
    expect((await isRateLimited(EMAIL, IP)).limited).toBe(true);

    await clearAttempts(EMAIL, IP);

    expect((await isRateLimited(EMAIL, IP)).limited).toBe(false);
  });

  it('a successful sign-in also frees the IP so a colleague is not blocked', async () => {
    for (let i = 0; i < 30; i += 1) {
      await recordFailedAttempt(`user${i}@example.com`, IP);
    }
    expect((await isRateLimited('new@example.com', IP)).limited).toBe(true);

    await clearAttempts('user0@example.com', IP);

    expect((await isRateLimited('new@example.com', IP)).limited).toBe(false);
  });

  it('reports a retry window rather than a permanent lockout', async () => {
    for (let i = 0; i < 10; i += 1) {
      await recordFailedAttempt(EMAIL, IP);
    }
    const result = await isRateLimited(EMAIL, IP);
    expect(result.retryAfterSeconds).toBeDefined();
    // The window is 15 minutes; never report more than that.
    expect(result.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
  });

  it('counts are independent per email', async () => {
    for (let i = 0; i < 10; i += 1) {
      await recordFailedAttempt(EMAIL, IP);
    }
    expect((await isRateLimited('someone@else.ng', '198.51.100.9')).limited).toBe(false);
  });
});
