'use client';

/**
 * Checklists manager (FR-045).
 *
 * A manager creates named checklists scoped to a venue with a recurrence (daily or
 * once) and adds task items (title + optional instructions). Daily checklist instances
 * are per-day by date, so nothing here creates "today's copy" — the staff screen reads
 * today's date and shows unticked items.
 */

import { useActionState, useState } from 'react';
import { addChecklistItemAction, createChecklistAction } from './actions';
import { initialChecklistState } from './state';

export interface ChecklistItemView {
  readonly id: string;
  readonly title: string;
  readonly instructions: string | null;
}

export interface ChecklistView {
  readonly id: string;
  readonly name: string;
  readonly venueId: string | null;
  readonly venueName: string;
  readonly recurrence: 'daily' | 'once';
  readonly items: readonly ChecklistItemView[];
}

export interface VenueOption {
  readonly id: string;
  readonly name: string;
}

export function ChecklistsManager({
  checklists,
  venues,
}: {
  checklists: readonly ChecklistView[];
  venues: readonly VenueOption[];
}) {
  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <NewChecklistForm venues={venues} />
      {checklists.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>No checklists yet.</p>
      ) : (
        checklists.map((checklist) => <ChecklistCard key={checklist.id} checklist={checklist} />)
      )}
    </div>
  );
}

function NewChecklistForm({ venues }: { venues: readonly VenueOption[] }) {
  const [state, action, pending] = useActionState(createChecklistAction, initialChecklistState);
  return (
    <form
      action={action}
      style={{ display: 'grid', gap: '0.75rem', padding: '1rem', border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff' }}
    >
      <h2 style={{ margin: 0, fontSize: '1.125rem' }}>New checklist</h2>
      {state.message !== null && (
        <p role="status" style={{ margin: 0, fontSize: '0.8125rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}>
          {state.message}
        </p>
      )}
      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))' }}>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Name
          <input name="name" required placeholder="Opening checklist" style={inputStyle} />
        </label>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Venue
          <select name="venueId" style={inputStyle}>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>{venue.name}</option>
            ))}
          </select>
        </label>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Recurrence
          <select name="recurrence" defaultValue="daily" style={inputStyle}>
            <option value="daily">Daily</option>
            <option value="once">One-off</option>
          </select>
        </label>
      </div>
      <button
        type="submit"
        disabled={pending}
        style={{ justifySelf: 'start', padding: '0.4rem 0.9rem', background: pending ? 'var(--color-text-subtle)' : 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 6, fontSize: '0.875rem', fontWeight: 600, cursor: pending ? 'not-allowed' : 'pointer' }}
      >
        {pending ? 'Creating…' : 'Create checklist'}
      </button>
    </form>
  );
}

function ChecklistCard({ checklist }: { checklist: ChecklistView }) {
  const [adding, setAdding] = useState(false);
  return (
    <section style={{ border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff', overflow: 'hidden' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.75rem 1rem', background: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)', flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            {checklist.name}
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              {checklist.venueName} · {checklist.recurrence === 'daily' ? 'Daily' : 'One-off'} · {checklist.items.length} task{checklist.items.length === 1 ? '' : 's'}
            </span>
          </h3>
        </div>
        <button
          type="button"
          onClick={() => setAdding((value) => !value)}
          style={{ padding: '0.3rem 0.7rem', background: '#fff', border: '1px solid var(--color-border-strong)', borderRadius: 6, fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer' }}
        >
          {adding ? 'Cancel' : 'Add task'}
        </button>
      </header>
      {checklist.items.length > 0 && (
        <ol style={{ margin: 0, padding: '0.75rem 1rem 0.75rem 1.75rem', fontSize: '0.875rem' }}>
          {checklist.items.map((item) => (
            <li key={item.id} style={{ marginBottom: '0.375rem' }}>
              <span style={{ fontWeight: 600 }}>{item.title}</span>
              {item.instructions !== null && (
                <span style={{ display: 'block', fontSize: '0.8125rem', color: 'var(--color-text-subtle)', whiteSpace: 'pre-wrap' }}>{item.instructions}</span>
              )}
            </li>
          ))}
        </ol>
      )}
      {adding && (
        <div style={{ borderTop: '1px solid var(--color-border)', padding: '1rem' }}>
          <AddItemForm checklistId={checklist.id} />
        </div>
      )}
    </section>
  );
}

function AddItemForm({ checklistId }: { checklistId: string }) {
  const [state, action, pending] = useActionState(addChecklistItemAction, initialChecklistState);
  return (
    <form action={action} style={{ display: 'grid', gap: '0.5rem' }}>
      <input type="hidden" name="checklistId" value={checklistId} />
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Task title
        <input name="title" required placeholder="Wipe down the bar" style={inputStyle} />
      </label>
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Instructions (optional)
        <textarea
          name="instructions"
          rows={4}
          maxLength={1000}
          placeholder="Use the blue cloth only"
          style={{ ...inputStyle, minHeight: '6rem', resize: 'vertical', lineHeight: 1.5 }}
        />
      </label>
      {state.message !== null && (
        <p role="status" style={{ margin: 0, fontSize: '0.75rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}>
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        style={{ justifySelf: 'start', padding: '0.35rem 0.75rem', background: pending ? 'var(--color-text-subtle)' : 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 6, fontSize: '0.8125rem', fontWeight: 600, cursor: pending ? 'not-allowed' : 'pointer' }}
      >
        {pending ? 'Saving…' : 'Add task'}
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
