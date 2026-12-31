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
      <section className="vhs-section">
        <h2>Today&apos;s checklists</h2>
        {checklists.length === 0 ? (
          <p className="vhs-section-sub">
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

      <section className="vhs-section">
        <h2>My tasks</h2>
        {myTasks.length === 0 ? (
          <p className="vhs-section-sub">No one-off tasks assigned to you.</p>
        ) : (
          <ul className="vhs-task-list">
            {myTasks.map((task) => (
              <OneOffTaskRow key={task.id} task={task} />
            ))}
          </ul>
        )}
      </section>

      {assignable && (
        <section className="vhs-section">
          <h2>Assign a one-off task</h2>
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
    <section className="vhs-checklist">
      <header className="vhs-checklist-head">
        <h3>{checklist.name}</h3>
        <span className="vhs-checklist-meta">
          {checklist.venueName} · {ticked}/{checklist.items.length} done
        </span>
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
    <li className="vhs-task-row" data-done={item.done}>
      <form action={action} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.625rem', flex: 1, minWidth: 0, flexWrap: 'wrap' }}>
        <input type="hidden" name="itemId" value={item.id} />
        <input type="hidden" name="tick" value={item.done ? 'false' : 'true'} />
        <button
          type="submit"
          className="vhs-tick"
          data-done={item.done}
          disabled={pending || (item.done && !canUntick)}
          aria-pressed={item.done}
          aria-label={item.done ? `Untick ${item.title}` : `Tick ${item.title}`}
        >
          {item.done ? '✓' : ''}
        </button>
        <div className="vhs-task-body">
          <p className="vhs-task-title">{item.title}</p>
          {item.instructions !== null && (
            <p className="vhs-task-instructions">{item.instructions}</p>
          )}
          {item.done && item.staffName !== null && (
            <p className="vhs-task-by">
              Ticked by {item.staffName}
              {item.completedAt !== null && ` at ${new Date(item.completedAt).toLocaleString()}`}
            </p>
          )}
        </div>
      </form>
      {state.message !== null && (
        <p className="vhs-state" role="status" data-tone={state.status === 'error' ? 'error' : 'ok'}>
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
    <li className="vhs-task-item">
      <div style={{ minWidth: 0, flex: 1 }}>
        <p className="vhs-task-title" style={done ? { color: 'var(--color-success)' } : undefined}>
          {task.title}
        </p>
        {task.instructions !== null && (
          <p className="vhs-task-instructions">{task.instructions}</p>
        )}
        {task.dueAt !== null && (
          <p className="vhs-task-by">Due {new Date(task.dueAt).toLocaleString()}</p>
        )}
      </div>
      <form action={action}>
        <input type="hidden" name="taskId" value={task.id} />
        <input type="hidden" name="done" value={done ? 'false' : 'true'} />
        <button
          type="submit"
          disabled={pending}
          className={done ? 'vhs-btn vhs-btn-sm vhs-btn-secondary' : 'vhs-btn vhs-btn-sm vhs-btn-primary'}
        >
          {pending ? '…' : done ? 'Reopen' : 'Mark done'}
        </button>
      </form>
      {state.message !== null && (
        <p className="vhs-state" role="status" style={{ width: '100%' }} data-tone={state.status === 'error' ? 'error' : 'ok'}>
          {state.message}
        </p>
      )}
    </li>
  );
}

function AssignTaskForm({ staff }: { staff: readonly StaffOption[] }) {
  const [state, action, pending] = useActionState(createTaskAction, initialTaskState);
  if (staff.length === 0) {
    return <p className="vhs-section-sub">Add staff before assigning tasks.</p>;
  }
  return (
    <form action={action} className="vhs-form">
      <label className="vhs-field">
        Title
        <input name="title" required placeholder="Restock the wine fridge" className="vhs-input" />
      </label>
      <label className="vhs-field">
        Instructions (optional)
        <textarea
          name="instructions"
          rows={5}
          maxLength={1000}
          placeholder="In your own words - step by step if it helps"
          className="vhs-input"
        />
        <span className="vhs-hint">1000 characters maximum. Line breaks are kept.</span>
      </label>
      <label className="vhs-field">
        Assign to
        <select name="assignedTo" required className="vhs-input">
          {staff.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <label className="vhs-field">
        Due (optional)
        <input name="dueAt" type="datetime-local" className="vhs-input" />
      </label>
      {state.message !== null && (
        <p className="vhs-state" role="status" data-tone={state.status === 'error' ? 'error' : 'ok'}>
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className="vhs-btn vhs-btn-primary" style={{ justifySelf: 'start' }}>
        {pending ? 'Saving…' : 'Assign task'}
      </button>
    </form>
  );
}
