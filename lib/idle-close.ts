/**
 * Idle session auto-close (FR-019).
 *
 * ## The rule
 *
 * A session open with no activity beyond the configured period (default 6 hours) is
 * closed as abandoned. A new scan then starts a fresh session, which is what makes the
 * "one open session per table" rule safe to rely on: without the sweep, a table that a
 * party walked away from stays open forever and blocks the next guest.
 *
 * ## Why this is a function, not just an endpoint
 *
 * The endpoint is a thin trigger. The decision — which sessions are stale, and what
 * closing one means — belongs here so it can be unit tested without a running server.
 * The database work is injected through a small interface, which makes the rules
 * testable and keeps the SQL out of the rule.
 *
 * ## What "abandoned" does NOT do
 *
 * It does not settle, refund or delete anything. An unpaid order stays unpaid and the
 * closure is recorded with `closure_reason = 'abandoned'`, which is the permitted value
 * the database comment names. The orders stay visible in reports; the sweep only frees
 * the table.
 */

export interface IdleSession {
  readonly id: string;
  readonly businessId: string;
  readonly servicePointId: string;
  readonly lastActivityAt: string;
  readonly openOrderCount: number;
}

export interface IdleCloseStore {
  /** Sessions currently open, scoped to one business (or all when null). */
  findOpenSessions(businessId: string | null): Promise<readonly IdleSession[]>;
  /** Close one session as abandoned. */
  closeSession(session: IdleSession, nowIso: string): Promise<void>;
}

/** Default idle period: six hours, as FR-019 names. */
export const DEFAULT_IDLE_HOURS = 6;

/**
 * Which sessions are stale at `now`?
 *
 * A session with an order still open (new/accepted/preparing/ready) is NOT closed: the
 * order is real work in progress, and sweeping it away would hide a ticket from the
 * kitchen. A table with only settled or stopped orders, idle past the limit, is safe to
 * close.
 */
export function selectIdleSessions(
  sessions: readonly IdleSession[],
  now: Date,
  idleHours: number = DEFAULT_IDLE_HOURS,
): IdleSession[] {
  const cutoffMs = now.getTime() - idleHours * 3_600_000;

  return sessions.filter((session) => {
    if (session.openOrderCount > 0) return false;
    const last = Date.parse(session.lastActivityAt);
    if (Number.isNaN(last)) return false; // a row with no parseable time is not "idle"
    return last < cutoffMs;
  });
}

export interface SweepResult {
  readonly scanned: number;
  readonly closed: number;
  readonly skippedWithOrders: number;
}

/**
 * Close a single stale session if it is due — the lazy counterpart of the cron sweep.
 *
 * ## Why this exists
 *
 * FR-019's sweep was a Vercel Cron every 15 minutes. On Vercel's **Hobby** plan a cron
 * may run only once per day, and the 15-minute expression fails the deployment. A
 * daily cron is the backstop, but a table abandoned at 10am should not stay "open"
 * until 3am: `placeOrder` reuses an open session on the table, so a stale one would
 * make the next guest's order join a dead session.
 *
 * So when a guest places an order on a service point we check THAT point's open session
 * (cheap, one row) and close it first if it is idle past the limit. Same rule, same
 * `selectIdleSessions`, just targeted at one table and run on demand.
 *
 * Returns true when the session was closed (so the caller knows to open a fresh one).
 */
export function shouldCloseSessionOnTouch(
  session: IdleSession,
  now: Date,
  idleHours: number = DEFAULT_IDLE_HOURS,
): boolean {
  return selectIdleSessions([session], now, idleHours).length === 1;
}

/**
 * Run one sweep.
 *
 * `now` is a parameter rather than `new Date()` so a test can pin the boundary. The
 * sweep is idempotent: a second run over the same data finds nothing left to close.
 */
export async function runIdleSweep(
  store: IdleCloseStore,
  options: { readonly businessId?: string | null; readonly now?: Date; readonly idleHours?: number } = {},
): Promise<SweepResult> {
  const now = options.now ?? new Date();
  const businessId = options.businessId ?? null;
  const idleHours = options.idleHours ?? DEFAULT_IDLE_HOURS;

  const sessions = await store.findOpenSessions(businessId);
  const stale = selectIdleSessions(sessions, now, idleHours);
  const nowIso = now.toISOString();

  for (const session of stale) {
    await store.closeSession(session, nowIso);
  }

  return {
    scanned: sessions.length,
    closed: stale.length,
    skippedWithOrders: sessions.filter((session) => session.openOrderCount > 0).length,
  };
}
