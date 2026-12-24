import { describe, expect, it } from 'vitest';
import { buildTaskNotices, canReceiveTaskNotices, isNewNoticeArrival, toNoticePayload } from './task-notices';
import type { TaskNoticeRow } from './task-notices';
import { buildActor } from './policy';
import { isPermission } from './permissions';

function actorWith(permissions: readonly string[]) {
  return buildActor(
    {
      userId: 'user-me',
      businessId: 'biz',
      roleId: 'role',
      permissions,
      venueIds: [],
      isOwner: false,
      isPlatformAdmin: false,
    },
    isPermission,
  );
}

const ME = 'user-me';
const OTHER = 'user-other';

function row(overrides: Partial<TaskNoticeRow> = {}): TaskNoticeRow {
  return {
    id: 'task-1',
    title: 'Restock the wine fridge',
    instructions: null,
    due_at: null,
    status: 'open',
    assigned_to: ME,
    ...overrides,
  };
}

describe('buildTaskNotices', () => {
  it('keeps only my open tasks', () => {
    const rows = [
      row({ id: 'mine-open' }),
      row({ id: 'mine-done', status: 'done' }),
      row({ id: 'theirs', assigned_to: OTHER }),
    ];
    const notices = buildTaskNotices(rows, ME);
    expect(notices.map((n) => n.id)).toEqual(['mine-open']);
  });

  it('orders by due time, with no-due last', () => {
    const rows = [
      row({ id: 'no-due', due_at: null }),
      row({ id: 'later', due_at: '2026-12-25T18:00:00.000Z' }),
      row({ id: 'sooner', due_at: '2026-12-24T18:00:00.000Z' }),
    ];
    expect(buildTaskNotices(rows, ME).map((n) => n.id)).toEqual(['sooner', 'later', 'no-due']);
  });

  it('carries the title and instructions through', () => {
    const [notice] = buildTaskNotices([row({ instructions: 'Check the Bar station.' })], ME);
    expect(notice?.title).toBe('Restock the wine fridge');
    expect(notice?.instructions).toBe('Check the Bar station.');
  });
});

describe('toNoticePayload', () => {
  it('counts what it lists', () => {
    const payload = toNoticePayload(ME, [row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c', status: 'done' })]);
    expect(payload.count).toBe(2);
    expect(payload.notices).toHaveLength(2);
  });

  it('is empty for someone with no tasks', () => {
    expect(toNoticePayload(ME, [])).toEqual({ count: 0, notices: [] });
  });
});

describe('canReceiveTaskNotices', () => {
  it('is false without task.complete, so no bell links to a 404', () => {
    const actor = actorWith(['order.read.venue']);
    expect(canReceiveTaskNotices(actor)).toBe(false);
  });

  it('is true for a waiter, who holds task.complete', () => {
    const actor = actorWith(['task.complete']);
    expect(canReceiveTaskNotices(actor)).toBe(true);
  });
});

describe('isNewNoticeArrival', () => {
  it('flags an id that was not there before', () => {
    const next = toNoticePayload(ME, [row({ id: 'a' }), row({ id: 'b' })]);
    expect(isNewNoticeArrival(['a'], next)).toBe(true);
  });

  it('is false when a notice disappears (count fell, nothing arrived)', () => {
    const next = toNoticePayload(ME, [row({ id: 'a' })]);
    expect(isNewNoticeArrival(['a', 'b'], next)).toBe(false);
  });
});
