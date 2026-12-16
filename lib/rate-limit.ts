/**
 * Sign-in rate limiting (NFR-002, auth-hardening).
 *
 * Deliberately in-memory and per-instance, which is a real limitation stated up
 * front: on serverless each warm instance has its own counter, so an attacker
 * spreading requests across cold starts sees a higher effective limit than this
 * suggests. It raises the cost of credential stuffing substantially without adding
 * a dependency or a database round-trip on every login.
 *
 * When this needs to be exact, move the counters to a table with a unique key on
 * (identifier, window_start) and an atomic increment — the same pattern the
 * short-link counter already uses.
 *
 * What this must never do: lock out a legitimate user permanently. Windows expire,
 * and a successful sign-in clears the counters for that identity.
 */

interface Bucket {
  count: number;
  /** Epoch ms after which this bucket is irrelevant. */
  resetAt: number;
}

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PER_EMAIL = 10;
const MAX_PER_IP = 30;

const byEmail = new Map<string, Bucket>();
const byIp = new Map<string, Bucket>();

function prune(map: Map<string, Bucket>, now: number): void {
  // Bounded work: only prune when the map is large enough to matter, so a normal
  // login never pays for a full scan.
  if (map.size < 500) return;
  for (const [key, bucket] of map) {
    if (bucket.resetAt <= now) map.delete(key);
  }
}

function bump(map: Map<string, Bucket>, key: string, now: number): number {
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

export interface RateLimitResult {
  readonly limited: boolean;
  /** Seconds until the caller may retry, when limited. */
  readonly retryAfterSeconds?: number;
}

/** Check whether this email or IP has exceeded its window. */
export async function isRateLimited(email: string, ip: string): Promise<RateLimitResult> {
  const now = Date.now();
  prune(byEmail, now);
  prune(byIp, now);

  const emailBucket = byEmail.get(email);
  const ipBucket = byIp.get(ip);

  const emailBlocked = emailBucket !== undefined && emailBucket.resetAt > now && emailBucket.count >= MAX_PER_EMAIL;
  const ipBlocked = ipBucket !== undefined && ipBucket.resetAt > now && ipBucket.count >= MAX_PER_IP;

  if (!emailBlocked && !ipBlocked) return { limited: false };

  const resets = [emailBucket, ipBucket]
    .filter((b): b is Bucket => b !== undefined && b.resetAt > now)
    .map((b) => b.resetAt);
  const soonest = Math.min(...resets);

  return {
    limited: true,
    retryAfterSeconds: Math.max(1, Math.ceil((soonest - now) / 1000)),
  };
}

/** Count a failed attempt against both identities. */
export async function recordFailedAttempt(email: string, ip: string): Promise<void> {
  const now = Date.now();
  bump(byEmail, email, now);
  bump(byIp, ip, now);
}

/**
 * Clear counters after a successful sign-in.
 *
 * Both are cleared: leaving the IP counter in place means one user's typos could
 * eventually block a colleague on the same office network.
 */
export async function clearAttempts(email: string, ip: string): Promise<void> {
  byEmail.delete(email);
  byIp.delete(ip);
}

/*
 * Public signup submissions (FR-005).
 *
 * A separate counter from the sign-in limiter, because the threat is different. A
 * stranger has no account to attack, so there is no email to lock; the risk is one
 * IP flooding the super admin's request queue. The limit is generous enough that a
 * shared office or a large family cannot trip it, and the unique index on pending
 * requests per email means a retry is a no-op rather than a second row anyway.
 */
const SIGNUP_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const SIGNUP_MAX_PER_IP = 20;

const signupByIp = new Map<string, Bucket>();

export async function isSignupRateLimited(ip: string): Promise<RateLimitResult> {
  const now = Date.now();
  const bucket = signupByIp.get(ip);
  if (!bucket || bucket.resetAt <= now) return { limited: false };
  if (bucket.count < SIGNUP_MAX_PER_IP) return { limited: false };
  return {
    limited: true,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

/** Count a submitted signup request against the caller's IP. */
export async function recordSignupSubmission(ip: string): Promise<void> {
  const now = Date.now();
  const existing = signupByIp.get(ip);
  if (!existing || existing.resetAt <= now) {
    signupByIp.set(ip, { count: 1, resetAt: now + SIGNUP_WINDOW_MS });
    return;
  }
  existing.count += 1;
}

/** Test helper. Not exported to application code. */
export function __resetRateLimitForTests(): void {
  byEmail.clear();
  byIp.clear();
  signupByIp.clear();
}

