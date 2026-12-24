'use client';

/**
 * Shifts manager (FR-044).
 *
 * A manager assigns a staff member to a venue for a period. Each saved shift lists
 * with a delete button. The page shows whether each staff member is on shift now (a
 * server-computed `onNow` boolean), because that is the fact the station board uses.
 */

import { useActionState, useState } from 'react';
import { createShiftAction, deleteShiftAction } from './actions';
import { initialShiftState } from './state';

export interface ShiftView {
  readonly id: string;
  readonly venueId: string;
  readonly venueName: string;
  readonly staffId: string;
  readonly staffName: string;
  readonly startsAt: string;
  readonly endsAt: string;
  /** True when now is within [starts_at, ends_at). */
  readonly activeNow: boolean;
}

export interface StaffOption {
  readonly id: string; // user_id
  readonly name: string;
}

export interface VenueOption {
  readonly id: string;
  readonly name: string;
}

export function ShiftsManager({
  shifts,
  venues,
  staff,
}: {
  shifts: readonly ShiftView[];
  venues: readonly VenueOption[];
  staff: readonly StaffOption[];
}) {
  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <NewShiftForm venues={venues} staff={staff} />

      <section>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.125rem' }}>
          Shifts<span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>{shifts.length}</span>
        </h2>
        {shifts.length === 0 ? (
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>No shifts yet.</p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
            {shifts.map((shift) => (
              <li
                key={shift.id}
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
                  <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
                    {shift.staffName} · {shift.venueName}
                    {shift.activeNow && (
                      <span
                        style={{
                          marginLeft: '0.5rem',
                          padding: '0.0625rem 0.375rem',
                          borderRadius: 4,
                          fontSize: '0.6875rem',
                          fontWeight: 700,
                          background: 'var(--color-success-bg)',
                          border: '1px solid var(--color-success-border)',
                          color: 'var(--color-success)',
                        }}
                      >
                        On shift now
                      </span>
                    )}
                  </p>
                  <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                    {new Date(shift.startsAt).toLocaleString()} – {new Date(shift.endsAt).toLocaleString()}
                  </p>
                </div>
                <form action={deleteShiftAction}>
                  <input type="hidden" name="shiftId" value={shift.id} />
                  <button
                    type="submit"
                    style={{
                      padding: '0.25rem 0.5rem',
                      background: 'var(--color-danger-bg)',
                      border: '1px solid var(--color-danger-border)',
                      borderRadius: 5,
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      color: 'var(--color-danger)',
                      cursor: 'pointer',
                    }}
                  >
                    Delete
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function NewShiftForm({
  venues,
  staff,
}: {
  venues: readonly VenueOption[];
  staff: readonly StaffOption[];
}) {
  const [state, action, pending] = useActionState(createShiftAction, initialShiftState);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');

  if (venues.length === 0 || staff.length === 0) {
    return (
      <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
        Add a venue and a staff member before scheduling shifts.
      </p>
    );
  }

  return (
    <form
      action={action}
      style={{
        display: 'grid',
        gap: '0.75rem',
        padding: '1rem',
        border: '1px solid var(--color-border)',
        borderRadius: 10,
        background: '#fff',
      }}
    >
      <h2 style={{ margin: 0, fontSize: '1.125rem' }}>Add a shift</h2>
      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.8125rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {state.message}
        </p>
      )}
      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))' }}>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Staff member
          <select name="staffId" required style={inputStyle}>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Venue
          <select name="venueId" required style={inputStyle}>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </label>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Starts
          <input
            type="datetime-local"
            name="startsAt"
            required
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
            style={inputStyle}
          />
        </label>
        <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
          Ends
          <input
            type="datetime-local"
            name="endsAt"
            required
            value={endsAt}
            onChange={(event) => setEndsAt(event.target.value)}
            style={inputStyle}
          />
        </label>
      </div>
      {Object.values(state.fieldErrors).length > 0 && (
        <div role="alert" style={{ fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
          {Object.values(state.fieldErrors).map((error) => (
            <p key={error} style={{ margin: 0 }}>{error}</p>
          ))}
        </div>
      )}
      <button
        type="submit"
        disabled={pending}
        style={{
          justifySelf: 'start',
          padding: '0.4rem 0.9rem',
          background: pending ? 'var(--color-text-subtle)' : 'var(--color-accent)',
          color: '#fff',
          border: 'none',
          borderRadius: 6,
          fontSize: '0.875rem',
          fontWeight: 600,
          cursor: pending ? 'not-allowed' : 'pointer',
        }}
      >
        {pending ? 'Saving…' : 'Save shift'}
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
