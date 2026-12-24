/**
 * Staff notices (bell icon) - pure rules.
 *
 * ## Why this is a separate module
 *
 * The bell in the console header must answer one question without touching a database:
 * "how many things are waiting for this staff member, and what are they?" That decision
 * is a small pure function so it can be unit tested, and so the server loader and the
 * poller can never disagree about what counts as a notice.
 *
 * ## What counts as a notice
 *
 * Only **open** one-off tasks assigned to this person. A completed task is not a
 * notice; reopening it makes it one again. Checklists are not notices - they are a
 * daily routine the staff member already sees on the tasks page, and counting them
 * would make the badge permanently non-zero, which teaches people to ignore it.
 *
 * If the person cannot open the tasks page at all (`task.complete` is false), they
 * get no notices - a bell that links to a 404 is worse than no bell.
 */

import type { Actor } from './policy';
import { allows } from './policy';

export interface TaskNotice {
  readonly id: string;
  readonly title: string;
  readonly instructions: string | null;
  readonly dueAt: string | null;
  readonly createdAt: string;
}

export interface TaskNoticeRow {
  readonly id: string;
  readonly title: string;
  readonly instructions: string | null;
  readonly due_at: string | null;
  readonly status: string;
  readonly assigned_to: string;
}

export interface NoticePayload {
  readonly count: number;
  readonly notices: readonly TaskNotice[];
}

/** Does this actor get a notices bell at all? */
export function canReceiveTaskNotices(actor: Actor): boolean {
  // The bell links to /console/tasks, which requires task.complete.
  return allows(actor, 'task.complete');
}

/**
 * Turn raw task rows into the notices this staff member should see.
 *
 * Rows are filtered to the actor's own, open-only, and ordered soonest-due first
 * (tasks without a due time last, because they are the least urgent).
 *
 * The caller is expected to have scoped the query to the actor's business and user
 * already; this function re-checks `assigned_to` so a wrongly scoped query cannot leak
 * another person's task into someone else's bell.
 */
export function buildTaskNotices(rows: readonly TaskNoticeRow[], userId: string): TaskNotice[] {
  return rows
    .filter((row) => row.assigned_to === userId && row.status === 'open')
    .map((row) => ({
      id: row.id,
      title: row.title,
      instructions: row.instructions,
      dueAt: row.due_at,
      createdAt: '',
    }))
    .sort((a, b) => {
      if (a.dueAt === null && b.dueAt === null) return 0;
      if (a.dueAt === null) return 1;
      if (b.dueAt === null) return -1;
      return a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0;
    });
}

/** Pack the list for the JSON endpoint / server render props. */
export function toNoticePayload(userId: string, rows: readonly TaskNoticeRow[]): NoticePayload {
  const notices = buildTaskNotices(rows, userId);
  return { count: notices.length, notices };
}

/**
 * Has the set of open notice ids changed between two payloads?
 *
 * Used by the poller so it only announces "new" when something was added - a task
 * being completed (count falling) is not an arrival.
 */
export function isNewNoticeArrival(previousIds: readonly string[], next: NoticePayload): boolean {
  const seen = new Set(previousIds);
  return next.notices.some((notice) => !seen.has(notice.id));
}
