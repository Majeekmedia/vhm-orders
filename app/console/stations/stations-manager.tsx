'use client';

/**
 * Stations manager (client decision 2026-12-24).
 *
 * Two jobs on one screen:
 *
 *   1. **Stations** — add, rename and remove the preparation stations.
 *   2. **Staff** — assign each staff member to the station(s) they work, so the board
 *      shows them only their station's tickets.
 */

import { useActionState, useState } from 'react';
import Link from 'next/link';
import {
  createStationAction,
  deleteStationAction,
  renameStationAction,
  setMemberStationsAction,
} from './actions';
import { initialStationState } from './state';

export interface StationView {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly isActive: boolean;
}

export interface StaffOption {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly roleName: string;
  readonly isOwner: boolean;
  readonly stationIds: readonly string[];
}

export function StationsManager({
  stations,
  staff,
  canOpenStaff,
}: {
  stations: readonly StationView[];
  staff: readonly StaffOption[];
  /** Whether this member may open the Staff page (`staff.manage`). */
  canOpenStaff: boolean;
}) {
  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      <section>
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>
          Stations
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {stations.length}
          </span>
        </h2>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          Each menu item is prepared at one of these stations. Orders split into one ticket
          per station.
        </p>

        <div style={{ border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
          {stations.length === 0 ? (
            <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
              No stations yet. Add one below — for example Bar or Kitchen.
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {stations.map((station) => (
                <StationRow key={station.id} station={station} />
              ))}
            </ul>
          )}
        </div>

        <NewStationForm />
      </section>

      <section>
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>
          Who receives which orders
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {staff.length} staff
          </span>
        </h2>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          Tick the station(s) each person works. A staff member with a station sees only
          that station&apos;s tickets on the board. Leave all unticked to give them no
          station scope (they see nothing unless their role is business-wide).
        </p>

        <div style={{ border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
          {staff.length === 0 ? (
            <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
              No active staff yet.{' '}
              {canOpenStaff ? (
                <>
                  <Link href="/console/staff" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                    Invite staff
                  </Link>{' '}
                  first, then come back to assign them to a station.
                </>
              ) : (
                'Ask the owner to invite staff first.'
              )}
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {staff.map((member) => (
                <StaffStationRow key={member.id} member={member} stations={stations} />
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function StationRow({ station }: { station: StationView }) {
  const [renameState, renameAction, renaming] = useActionState(renameStationAction, initialStationState);
  const [deleteState, deleteAction, deleting] = useActionState(deleteStationAction, initialStationState);
  const [editing, setEditing] = useState(false);

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.75rem 1rem',
        borderTop: '1px solid var(--color-border)',
        flexWrap: 'wrap',
      }}
    >
      {editing ? (
        <form action={renameAction} style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', flex: 1 }}>
          <input type="hidden" name="stationId" value={station.id} />
          <input
            name="name"
            defaultValue={station.name}
            aria-label={`Rename ${station.name}`}
            style={{
              padding: '0.3125rem 0.4375rem',
              border: '1px solid var(--color-border-strong)',
              borderRadius: 5,
              fontSize: '0.8125rem',
              fontFamily: 'inherit',
            }}
          />
          <button type="submit" disabled={renaming} style={smallButtonStyle}>
            {renaming ? '…' : 'Save'}
          </button>
          <button type="button" onClick={() => setEditing(false)} style={smallButtonStyle}>
            Cancel
          </button>
        </form>
      ) : (
        <span style={{ fontSize: '0.9375rem', fontWeight: 600 }}>{station.name}</span>
      )}

      <div style={{ display: 'flex', gap: '0.375rem', alignItems: 'center' }}>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} style={smallButtonStyle}>
            Rename
          </button>
        )}
        <form action={deleteAction}>
          <input type="hidden" name="stationId" value={station.id} />
          <button
            type="submit"
            disabled={deleting}
            title="Remove this station. Refused while menu items still use it."
            style={{ ...smallButtonStyle, color: 'var(--color-danger)', borderColor: 'var(--color-danger-border)' }}
          >
            {deleting ? '…' : 'Remove'}
          </button>
        </form>
      </div>

      {(renameState.message !== null || deleteState.message !== null) && (
        <p
          role="status"
          style={{
            margin: 0,
            width: '100%',
            fontSize: '0.75rem',
            color:
              renameState.status === 'error' || deleteState.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {renameState.message ?? deleteState.message}
        </p>
      )}
    </li>
  );
}

function NewStationForm() {
  const [state, action, pending] = useActionState(createStationAction, initialStationState);

  return (
    <form
      action={action}
      style={{
        display: 'flex',
        gap: '0.5rem',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        marginTop: '0.75rem',
      }}
    >
      <div style={{ display: 'grid', gap: '0.25rem', flex: '1 1 14rem' }}>
        <label htmlFor="new-station-name" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
          New station name
        </label>
        <input
          id="new-station-name"
          name="name"
          placeholder="e.g. Hot Line"
          aria-invalid={Boolean(state.fieldErrors['name'])}
          style={{
            padding: '0.4375rem 0.5rem',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 6,
            fontSize: '0.875rem',
            fontFamily: 'inherit',
          }}
        />
        {state.fieldErrors['name'] !== undefined && (
          <p role="alert" style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-danger)' }}>
            {state.fieldErrors['name']}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={pending}
        style={{
          marginTop: '1.125rem',
          padding: '0.4375rem 0.75rem',
          background: 'var(--color-text)',
          color: '#fff',
          border: 'none',
          borderRadius: 6,
          fontSize: '0.8125rem',
          fontWeight: 600,
          cursor: pending ? 'not-allowed' : 'pointer',
        }}
      >
        {pending ? '…' : 'Add station'}
      </button>
      {state.message !== null && state.fieldErrors['name'] === undefined && (
        <p
          role="status"
          style={{
            margin: '1.125rem 0 0',
            fontSize: '0.75rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

function StaffStationRow({
  member,
  stations,
}: {
  member: StaffOption;
  stations: readonly StationView[];
}) {
  const [state, action, pending] = useActionState(setMemberStationsAction, initialStationState);

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.75rem 1rem',
        borderTop: '1px solid var(--color-border)',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 12rem' }}>
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
          {member.displayName}
          {member.isOwner && (
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              owner
            </span>
          )}
        </p>
        <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>{member.roleName}</p>
      </div>

      <form action={action} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <input type="hidden" name="memberId" value={member.id} />
        {stations.length === 0 ? (
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>Add a station first.</span>
        ) : (
          stations.map((station) => (
            <label
              key={station.id}
              style={{ display: 'flex', gap: '0.3125rem', alignItems: 'center', fontSize: '0.8125rem' }}
            >
              <input
                type="checkbox"
                name="stationIds"
                value={station.id}
                defaultChecked={member.stationIds.includes(station.id)}
              />
              {station.name}
            </label>
          ))
        )}
        {stations.length > 0 && (
          <button type="submit" disabled={pending} style={smallButtonStyle}>
            {pending ? '…' : 'Save'}
          </button>
        )}
      </form>

      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            width: '100%',
            fontSize: '0.75rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {state.message}
        </p>
      )}
    </li>
  );
}

const smallButtonStyle: React.CSSProperties = {
  padding: '0.25rem 0.5rem',
  background: '#fff',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 5,
  fontSize: '0.6875rem',
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
};
