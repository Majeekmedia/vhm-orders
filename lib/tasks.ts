/**
 * Shifts, checklists and one-off tasks (FR-044, FR-045, FR-046, FR-047).
 *
 * Pure validation and decision helpers so every rule is unit-tested without a database
 * or a Next runtime, and so the server actions stay thin. The database tables and the
 * RLS live in `supabase/migrations/20261227000000_m4_shifts_checklists_tasks.sql`.
 */

/** A date (YYYY-MM-DD) for one checklist day. A new day means a new key. */
export type ShiftDate = string;

/**
 * The calendar date for a moment, in the business's timezone (FR-045: "when a new day
 * starts"). Returns `YYYY-MM-DD`.
 *
 * Uses `Intl.DateTimeFormat` with the business timezone rather than `Date#toISOString`,
 * because "today" is a local fact: an order at 00:30 in Lagos must count as the new day,
 * not still yesterday in UTC. Falls back to UTC if the zone is unavailable.
 */
export function localDateFor(moment: Date, timezone: string): ShiftDate {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    // en-CA formats as YYYY-MM-DD.
    return formatter.format(moment);
  } catch {
    return moment.toISOString().slice(0, 10);
  }
}

export interface ShiftInput {
  readonly venueId: string;
  readonly staffId: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, string>>;
}

const UUID = /^[0-9a-f-]{36}$/i;

/** Validate a shift's shape: a venue, a staff member, and ends after starts. */
export function validateShift(input: ShiftInput): ValidationResult {
  const errors: Record<string, string> = {};
  if (!UUID.test(input.venueId.trim())) errors['venueId'] = 'Choose a venue.';
  if (!UUID.test(input.staffId.trim())) errors['staffId'] = 'Choose a staff member.';

  const starts = Date.parse(input.startsAt);
  const ends = Date.parse(input.endsAt);
  if (Number.isNaN(starts)) errors['startsAt'] = 'Enter a start date and time.';
  if (Number.isNaN(ends)) errors['endsAt'] = 'Enter an end date and time.';
  if (!Number.isNaN(starts) && !Number.isNaN(ends) && ends <= starts) {
    errors['endsAt'] = 'The shift must end after it starts.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Is a shift active at `moment`?
 *
 * FR-044: "Only staff on an active shift appear in the station board's assignment
 * list." A shift is active when the moment is inside [starts_at, ends_at). The end is
 * exclusive so a shift ending at 10:00 does not overlap the next one starting at 10:00.
 */
export function isShiftActive(
  shift: { readonly startsAt: string; readonly endsAt: string },
  moment: Date,
): boolean {
  const t = moment.getTime();
  return Date.parse(shift.startsAt) <= t && t < Date.parse(shift.endsAt);
}

/**
 * The staff who are "on duty" now, for the board's assignment list (FR-044).
 *
 * Returns the distinct staff ids with an active shift at this moment. Distinct because
 * one person may hold two shifts that overlap at the moment, and the assignment list is
 * one entry per person, not per shift.
 */
export function staffOnShiftNow(
  shifts: readonly { readonly staffId: string; readonly startsAt: string; readonly endsAt: string }[],
  moment: Date,
): string[] {
  const ids = new Set<string>();
  for (const shift of shifts) {
    if (isShiftActive(shift, moment)) ids.add(shift.staffId);
  }
  return [...ids];
}

export interface ChecklistItemInput {
  readonly title: string;
  readonly instructions?: string;
}

/** Validate a checklist item / a one-off task title (shared rules). */
export function validateTaskTitle(title: string, instructions?: string): ValidationResult {
  const errors: Record<string, string> = {};
  const trimmed = title.trim();
  if (trimmed === '') errors['title'] = 'A title is required.';
  else if (trimmed.length > 120) errors['title'] = 'Title must be 120 characters or fewer.';
  if (instructions !== undefined && instructions.length > 1000) {
    errors['instructions'] = 'Instructions must be 1000 characters or fewer.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export type Recurrence = 'daily' | 'once';

/** Validate a checklist definition (FR-045). */
export function validateChecklist(input: {
  readonly name: string;
  readonly recurrence: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  const name = input.name.trim();
  if (name === '') errors['name'] = 'A checklist name is required.';
  else if (name.length > 120) errors['name'] = 'Name must be 120 characters or fewer.';
  if (input.recurrence !== 'daily' && input.recurrence !== 'once') {
    errors['recurrence'] = 'Choose daily or one-off.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export interface ChecklistCompletionRow {
  readonly checklistItemId: string;
  readonly shiftDate: string;
  readonly staffId: string;
}

/**
 * May this staff member tick this task today, or is it already ticked by someone else?
 *
 * FR-046: "the task cannot be unticked by another staff member". A task ticked by
 * staff A on a given day is closed; staff B may not untick it (or re-tick it). The
 * task is "done for the day" once any completion row exists for (item, date).
 */
export type TickDecision =
  | { readonly kind: 'tick' }
  | { readonly kind: 'already_done'; readonly byStaffId: string };

export function decideTick(
  existing: ChecklistCompletionRow | undefined,
  togglingTo: boolean,
  currentStaffId: string,
): TickDecision | { readonly kind: 'untick' } | { readonly kind: 'not_yours' } {
  if (togglingTo) {
    if (existing === undefined) return { kind: 'tick' };
    return { kind: 'already_done', byStaffId: existing.staffId };
  }
  // Untick request: only the person who ticked it may untick it.
  if (existing === undefined) return { kind: 'untick' };
  if (existing.staffId !== currentStaffId) return { kind: 'not_yours' };
  return { kind: 'untick' };
}

/**
 * Which items are "open today" for a checklist on a date.
 *
 * FR-045: a daily checklist gets a fresh instance each day with all tasks unticked and
 * the previous day's record retained. So this is purely a function of (items, completions
 * for that date): an item with no completion row for the date is unticked; one with a
 * row is ticked (by that staff member at that time). Completed rows for *other* dates
 * are ignored here — that is what makes yesterday's record untouched and today fresh.
 */
export function checklistDayState(
  items: readonly { readonly id: string }[],
  completionsForDate: readonly (ChecklistCompletionRow & {
    readonly staffName: string | null;
    readonly completedAt: string;
  })[],
): { readonly itemId: string; readonly done: boolean; readonly staffId: string | null; readonly staffName: string | null; readonly completedAt: string | null }[] {
  const byItem = new Map(completionsForDate.map((c) => [c.checklistItemId, c]));
  return items.map((item) => {
    const done = byItem.get(item.id);
    return {
      itemId: item.id,
      done: done !== undefined,
      staffId: done?.staffId ?? null,
      staffName: done?.staffName ?? null,
      completedAt: done?.completedAt ?? null,
    };
  });
}

/**
 * Filter one-off tasks to the ones a staff member should see (FR-047).
 *
 * Acceptance: "an assigned one-off task ... appears in their list and not in others'".
 * So this is only tasks whose `assigned_to` is the staff member. A manager may also see
 * all tasks (they assign them) but that is the manager list, not this one.
 */
export function tasksForStaff<T extends { readonly assignedTo: string | null; readonly status: string }>(
  tasks: readonly T[],
  staffId: string,
): T[] {
  return tasks.filter((task) => task.assignedTo === staffId);
}
