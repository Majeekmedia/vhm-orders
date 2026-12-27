'use client';

/**
 * Staff tasks screen (FR-046, FR-047).
 *
 * Two lists:
 *   - Today's checklists: each task has a tick control; a done task shows who ticked
 *     it and when. Only the person who ticked it can untick.
 *   - My one-off tasks: tasks assigned to this staff member, with a due time.
 *
 * If the signed-in user can assign tasks, a small form assigns a new one-off task (the
 * manager's view of the same screen).
 */

import { useActionState } from 'react';
import Link from 'next/link';
import {
  createTaskAction,
  setTaskStatusAction,
  tickChecklistItemAction,
} from './actions';
import { initialTaskState } from './state';

export interface TaskItemView {
  readonly id: string;
  readonly title: string;
  readonly instructions: string | null;
  readonly done: boolean;
  readonly staffName: string | null;
  readonly completedAt: string | null;
}

export interface ChecklistDayView {
  readonly id: string;
  readonly name: string;
  readonly venueName: string;
  readonly items: readonly TaskItemView[];
}

export interface OneOffTaskView {
  readonly id: string;
  readonly title: string;
  readonly instructions: string | null;
  readonly dueAt: string | null;
  readonly status: 'open' | 'done';
}

export interface StaffOption {
  readonly id: string;
  readonly name: string;
}

export function TasksManager({
  checklists,
  myTasks,
  assignable,
  staff,
  currentUserId,
  canOpenChecklists,
}: {
  checklists: readonly ChecklistDayView[];
  myTasks: readonly OneOffTaskView[];
  assignable: boolean;
  staff: readonly StaffOption[];
  currentUserId: string;
  /** Whether this member may open the Checklists page (`checklist.manage`). */
  canOpenChecklists: boolean;
}) {
  return (
    <div style={{ display: 'grid', gap: '1.75rem' }}>
      <section>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.125rem' }}>Today&apos;s checklists</h2>
        {checklists.length === 0 ? (
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
            Nothing on the checklist for today.{' '}
            {canOpenChecklists ? (
              <>
                <Link href="/console/checklists" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                  Manage checklists
                </Link>{' '}
                to create one for your team.
              </>
            ) : (
              'Your manager sets these up.'
            )}
          </p>
        ) : (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {checklists.map((checklist) => (
              <ChecklistDayCard key={checklist.id} checklist={checklist} currentUserId={currentUserId} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.125rem' }}>My tasks</h2>
        {myTasks.length === 0 ? (
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>No one-off tasks assigned to you.</p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
            {myTasks.map((task) => (
              <OneOffTaskRow key={task.id} task={task} />
            ))}
          </ul>
        )}
      </section>

      {assignable && (
        <section>
          <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.125rem' }}>Assign a one-off task</h2>
          <AssignTaskForm staff={staff} />
        </section>
      )}
    </div>
  );
}

function ChecklistDayCard({
  checklist,
  currentUserId,
}: {
  checklist: ChecklistDayView;
  currentUserId: string;
}) {
  const ticked = checklist.items.filter((item) => item.done).length;
  return (
    <section style={{ border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff', overflow: 'hidden' }}>
      <header style={{ padding: '0.75rem 1rem', background: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)' }}>
        <h3 style={{ margin: 0, fontSize: '1rem' }}>
          {checklist.name}
          <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {checklist.venueName} · {ticked}/{checklist.items.length} done
          </span>
        </h3>
      </header>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {checklist.items.map((item) => (
          <ChecklistTaskRow key={item.id} item={item} currentUserId={currentUserId} />
        ))}
      </ul>
    </section>
  );
}

function ChecklistTaskRow({ item, currentUserId }: { item: TaskItemView; currentUserId: string }) {
  const [state, action, pending] = useActionState(tickChecklistItemAction, initialTaskState);
  const isMine = item.done && item.staffName !== null;
  const canUntick = !item.done || (item.done && isMine);

  return (
    <li style={{ padding: '0.625rem 1rem', borderTop: '1px solid var(--color-border)' }}>
      <form action={action} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.625rem', flexWrap: 'wrap' }}>
        <input type="hidden" name="itemId" value={item.id} />
        <input type="hidden" name="tick" value={item.done ? 'false' : 'true'} />
        <button
          type="submit"
          disabled={pending || (item.done && !canUntick)}
          aria-pressed={item.done}
          style={{
            flex: '0 0 auto',
            marginTop: 2,
            minWidth: '1.5rem',
            height: '1.5rem',
            borderRadius: 5,
            border: `1px solid ${item.done ? '#16a34a' : 'var(--color-border-strong)'}`,
            background: item.done ? '#16a34a' : '#fff',
            color: '#fff',
            fontWeight: 700,
            fontSize: '0.75rem',
            cursor: pending ? 'not-allowed' : item.done && !canUntick ? 'not-allowed' : 'pointer',
            opacity: item.done && !canUntick ? 0.6 : 1,
          }}
        >
          {item.done ? '✓' : ''}
        </button>
        <div style={{ flex: 1, minWidth: '12rem' }}>
          <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600, color: item.done ? 'var(--color-success)' : 'var(--color-text)' }}>
            {item.title}
          </p>
          {item.instructions !== null && (
            <p style={{ margin: '0.125rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)', whiteSpace: 'pre-wrap' }}>{item.instructions}</p>
          )}
          {item.done && item.staffName !== null && (
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              Ticked by {item.staffName}
              {item.completedAt !== null && ` at ${new Date(item.completedAt).toLocaleString()}`}
            </p>
          )}
        </div>
      </form>
      {state.message !== null && (
        <p role="status" style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}>
          {state.message}
        </p>
      )}
    </li>
  );
}

function OneOffTaskRow({ task }: { task: OneOffTaskView }) {
  const [state, action, pending] = useActionState(setTaskStatusAction, initialTaskState);
  const done = task.status === 'done';
  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.625rem 0.875rem',
        border: '1px solid var(--color-border)',
        borderRadius: 8,
        background: '#fff',
        flexWrap: 'wrap',
      }}
    >
      <div>
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600, color: done ? 'var(--color-success)' : 'var(--color-text)' }}>
          {task.title}
        </p>
        {task.instructions !== null && (
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)', whiteSpace: 'pre-wrap' }}>{task.instructions}</p>
        )}
        {task.dueAt !== null && (
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            Due {new Date(task.dueAt).toLocaleString()}
          </p>
        )}
      </div>
      <form action={action}>
        <input type="hidden" name="taskId" value={task.id} />
        <input type="hidden" name="done" value={done ? 'false' : 'true'} />
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.25rem 0.6rem',
            background: done ? '#fff' : '#16a34a',
            color: done ? 'var(--color-success)' : '#fff',
            border: `1px solid ${done ? 'var(--color-success-border)' : 'none'}`,
            borderRadius: 5,
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: pending ? 'not-allowed' : 'pointer',
          }}
        >
          {pending ? '…' : done ? 'Reopen' : 'Mark done'}
        </button>
      </form>
      {state.message !== null && (
        <p role="status" style={{ margin: 0, width: '100%', fontSize: '0.75rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}>
          {state.message}
        </p>
      )}
    </li>
  );
}

function AssignTaskForm({ staff }: { staff: readonly StaffOption[] }) {
  const [state, action, pending] = useActionState(createTaskAction, initialTaskState);
  if (staff.length === 0) {
    return <p style={{ fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>Add staff before assigning tasks.</p>;
  }
  return (
    <form action={action} style={{ display: 'grid', gap: '0.5rem', padding: '1rem', border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff', maxWidth: '32rem' }}>
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Title
        <input name="title" required placeholder="Restock the wine fridge" style={inputStyle} />
      </label>
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Instructions (optional)
        <textarea
          name="instructions"
          rows={5}
          maxLength={1000}
          placeholder="In your own words - step by step if it helps"
          style={{ ...inputStyle, minHeight: '8rem', resize: 'vertical', lineHeight: 1.5 }}
        />
        <span style={{ fontWeight: 400, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
          1000 characters maximum. Line breaks are kept.
        </span>
      </label>
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Assign to
        <select name="assignedTo" required style={inputStyle}>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Due (optional)
        <input name="dueAt" type="datetime-local" style={inputStyle} />
      </label>
      {state.message !== null && (
        <p role="status" style={{ margin: 0, fontSize: '0.75rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}>
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        style={{ justifySelf: 'start', padding: '0.4rem 0.9rem', background: pending ? 'var(--color-text-subtle)' : 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 6, fontSize: '0.875rem', fontWeight: 600, cursor: pending ? 'not-allowed' : 'pointer' }}
      >
        {pending ? 'Saving…' : 'Assign task'}
      </button>
    </form>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '0.5rem 0.625rem',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 6,
  fontSize: '0.875rem',
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
};
