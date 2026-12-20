import { describe, expect, it } from 'vitest';
import {
  checklistDayState,
  decideTick,
  isShiftActive,
  localDateFor,
  staffOnShiftNow,
  tasksForStaff,
  validateChecklist,
  validateShift,
  validateTaskTitle,
} from './tasks';

const VENUE = '11111111-0000-0000-0000-000000000001';
const STAFF_A = '22222222-0000-0000-0000-000000000001';
const STAFF_B = '33333333-0000-0000-0000-000000000002';

describe('localDateFor (FR-045 "a new day starts")', () => {
  it('uses the business timezone, not UTC', () => {
    // 23:30 UTC on 2026-12-20 is already 00:30 on 2026-12-21 in Lagos (UTC+1).
    const moment = new Date('2026-12-20T23:30:00.000Z');
    expect(localDateFor(moment, 'Africa/Lagos')).toBe('2026-12-21');
  });

  it('formats as YYYY-MM-DD', () => {
    expect(localDateFor(new Date('2026-12-20T12:00:00.000Z'), 'Africa/Lagos')).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
  });
});

describe('shift validation and activity (FR-044)', () => {
  it('accepts a valid shift', () => {
    expect(
      validateShift({
        venueId: VENUE,
        staffId: STAFF_A,
        startsAt: '2026-12-20T08:00:00.000Z',
        endsAt: '2026-12-20T16:00:00.000Z',
      }).valid,
    ).toBe(true);
  });

  it('refuses a shift that ends before it starts', () => {
    const result = validateShift({
      venueId: VENUE,
      staffId: STAFF_A,
      startsAt: '2026-12-20T16:00:00.000Z',
      endsAt: '2026-12-20T08:00:00.000Z',
    });
    expect(result.valid).toBe(false);
    expect(result.errors['endsAt']).toBeTruthy();
  });

  it('refuses missing venue or staff', () => {
    const result = validateShift({
      venueId: '',
      staffId: '',
      startsAt: '2026-12-20T08:00:00.000Z',
      endsAt: '2026-12-20T16:00:00.000Z',
    });
    expect(result.errors['venueId']).toBeTruthy();
    expect(result.errors['staffId']).toBeTruthy();
  });

  it('treats the end as exclusive so adjacent shifts do not overlap', () => {
    const shift = { startsAt: '2026-12-20T08:00:00.000Z', endsAt: '2026-12-20T16:00:00.000Z' };
    expect(isShiftActive(shift, new Date('2026-12-20T08:00:00.000Z'))).toBe(true);
    expect(isShiftActive(shift, new Date('2026-12-20T15:59:59.000Z'))).toBe(true);
    expect(isShiftActive(shift, new Date('2026-12-20T16:00:00.000Z'))).toBe(false);
    expect(isShiftActive(shift, new Date('2026-12-20T07:59:59.000Z'))).toBe(false);
  });

  it('lists distinct staff on shift now (one entry per person even with two overlapping shifts)', () => {
    const shifts = [
      { staffId: STAFF_A, startsAt: '2026-12-20T08:00:00.000Z', endsAt: '2026-12-20T16:00:00.000Z' },
      { staffId: STAFF_A, startsAt: '2026-12-20T10:00:00.000Z', endsAt: '2026-12-20T12:00:00.000Z' },
      { staffId: STAFF_B, startsAt: '2026-12-20T18:00:00.000Z', endsAt: '2026-12-20T22:00:00.000Z' },
    ];
    const onNow = staffOnShiftNow(shifts, new Date('2026-12-20T11:00:00.000Z'));
    expect(onNow).toEqual([STAFF_A]);
  });

  it('returns nobody when no shift covers the moment (FR-044 acceptance)', () => {
    const shifts = [
      { staffId: STAFF_A, startsAt: '2026-12-20T08:00:00.000Z', endsAt: '2026-12-20T16:00:00.000Z' },
    ];
    expect(staffOnShiftNow(shifts, new Date('2026-12-20T17:00:00.000Z'))).toEqual([]);
  });
});

describe('task title and checklist validation (FR-045/047)', () => {
  it('requires a non-blank task title and caps its length', () => {
    expect(validateTaskTitle('   ').errors['title']).toBeTruthy();
    expect(validateTaskTitle('x'.repeat(121)).errors['title']).toBeTruthy();
    expect(validateTaskTitle('Wipe the bar').valid).toBe(true);
  });

  it('caps instructions length', () => {
    expect(validateTaskTitle('T', 'x'.repeat(1001)).errors['instructions']).toBeTruthy();
  });

  it('accepts daily or once recurrence only', () => {
    expect(validateChecklist({ name: 'Open', recurrence: 'daily' }).valid).toBe(true);
    expect(validateChecklist({ name: 'Open', recurrence: 'once' }).valid).toBe(true);
    expect(validateChecklist({ name: 'Open', recurrence: 'weekly' }).valid).toBe(false);
    expect(validateChecklist({ name: '', recurrence: 'daily' }).errors['name']).toBeTruthy();
  });
});

describe('checklist completion rules (FR-046)', () => {
  const completion = (overrides: Partial<{ checklistItemId: string; shiftDate: string; staffId: string }> = {}) => ({
    checklistItemId: 'item-1',
    shiftDate: '2026-12-20',
    staffId: STAFF_A,
    ...overrides,
  });

  it('ticks a task with no completion yet', () => {
    expect(decideTick(undefined, true, STAFF_A)).toEqual({ kind: 'tick' });
  });

  it('treats a task as already done once ticked (another staff cannot re-tick)', () => {
    const result = decideTick(completion(), true, STAFF_B);
    expect(result).toEqual({ kind: 'already_done', byStaffId: STAFF_A });
  });

  it('lets the staff who ticked it untick it', () => {
    expect(decideTick(completion(), false, STAFF_A)).toEqual({ kind: 'untick' });
  });

  it('refuses another staff member unticking a task (FR-046 acceptance)', () => {
    expect(decideTick(completion(), false, STAFF_B)).toEqual({ kind: 'not_yours' });
  });

  it('shows today as fresh with all tasks unticked when only yesterday is done', () => {
    const items = [{ id: 'item-1' }, { id: 'item-2' }];
    const today = checklistDayState(items, []);
    expect(today.every((s) => !s.done)).toBe(true);

    const doneToday = checklistDayState(items, [
      {
        checklistItemId: 'item-1',
        shiftDate: '2026-12-20',
        staffId: STAFF_A,
        staffName: 'Ada Okafor',
        completedAt: '2026-12-20T09:15:00.000Z',
      },
    ]);
    expect(doneToday[0]?.done).toBe(true);
    expect(doneToday[1]?.done).toBe(false);
  });

  it('retains the staff name and timestamp of the tick', () => {
    const state = checklistDayState(
      [{ id: 'item-1' }],
      [
        {
          checklistItemId: 'item-1',
          shiftDate: '2026-12-20',
          staffId: STAFF_A,
          staffName: 'Ada Okafor',
          completedAt: '2026-12-20T09:15:00.000Z',
        },
      ],
    );
    expect(state[0]?.staffName).toBe('Ada Okafor');
    expect(state[0]?.completedAt).toBe('2026-12-20T09:15:00.000Z');
  });
});

describe('tasksForStaff (FR-047)', () => {
  const tasks = [
    { id: 't1', assignedTo: STAFF_A, status: 'open' },
    { id: 't2', assignedTo: STAFF_B, status: 'open' },
    { id: 't3', assignedTo: STAFF_A, status: 'done' },
  ];

  it('shows a staff member only their own tasks (FR-047 acceptance)', () => {
    expect(tasksForStaff(tasks, STAFF_A).map((t) => t.id)).toEqual(['t1', 't3']);
    expect(tasksForStaff(tasks, STAFF_B).map((t) => t.id)).toEqual(['t2']);
  });

  it('shows nothing to someone with no assignments', () => {
    expect(tasksForStaff(tasks, 'someone-else')).toEqual([]);
  });
});
