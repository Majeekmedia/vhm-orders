'use client';

/**
 * Venues and QR codes (FR-015, FR-016).
 *
 * The QR is shown as a **link and as raw text**. The link lets an owner test it
 * immediately on their own phone; the text can be pasted into any QR generator for a
 * printed sticker. A QR *image* would be nicer, but the URL is what must be right — a
 * broken image is a bug, a wrong URL is a wrong order.
 *
 * Each point shows its state plainly: "Open" means a guest scanning it can order right
 * now. "Closed" means the sticker works but tells them to ask staff.
 */

import { useActionState, useState } from 'react';
import { LAYOUT_LABELS, MENU_LAYOUTS, type MenuLayout } from '@/lib/branding';
import { VENUE_KIND_LABELS, KIND_LABELS, SERVICE_POINT_KINDS, type ServicePointKind, type VenueKind } from '@/lib/venues';
import {
  createServicePointAction,
  createVenueAction,
  regenerateQrAction,
  setAskTableOnScanAction,
  setVenueLayoutAction,
  toggleServicePointAction,
} from './actions';
import { initialVenueState } from './state';

export interface ServicePointView {
  readonly id: string;
  readonly label: string;
  readonly kind: ServicePointKind;
  readonly status: string;
  readonly capacity: number | null;
  readonly qrToken: string;
  readonly url: string;
}

export interface VenueView {
  readonly id: string;
  readonly name: string;
  readonly kind: VenueKind;
  readonly isActive: boolean;
  /** URL segment for this venue's own page: /<business>/v/<slug>. */
  readonly slug: string | null;
  readonly description: string;
  readonly coverImageUrl: string | null;
  /** FR-008: this venue's explicit menu layout override, or null when it inherits. */
  readonly layoutOverride: MenuLayout | null;
  /** FR-008: the layout customers see here (override or the business's choice). */
  readonly effectiveLayout: MenuLayout;
  /** Client decision 2026-12-22: ask guests which table they are at before ordering. */
  readonly askTableOnScan: boolean;
  readonly points: readonly ServicePointView[];
}

export function VenueManager({ venues }: { venues: readonly VenueView[] }) {
  const [showNewVenue, setShowNewVenue] = useState(venues.length === 0);

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '1.125rem' }}>
          Venues
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: '#64748b' }}>
            {venues.length}
          </span>
        </h2>
        {!showNewVenue && (
          <button type="button" onClick={() => setShowNewVenue(true)} style={primaryButtonStyle}>
            Add venue
          </button>
        )}
      </div>

      {showNewVenue && <NewVenueForm onDone={() => setShowNewVenue(false)} />}

      {venues.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: '#475569' }}>
          No venues yet. A venue is one operating unit — a restaurant, a bar, a hotel or a
          court. Add one, then add its tables or rooms to get QR codes.
        </p>
      ) : (
        venues.map((venue) => <VenueCard key={venue.id} venue={venue} />)
      )}
    </div>
  );
}

/**
 * Set this venue's menu layout (FR-008).
 *
 * FR-008: the layout is set at business level with an optional per-venue override.
 * "Use the business setting" removes the override; picking a layout stores one. Only
 * the venue's own customers see the difference.
 */
function VenueLayoutControl({ venue }: { venue: VenueView }) {
  const [state, action, pending] = useActionState(setVenueLayoutAction, initialVenueState);

  return (
    <form action={action} style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
      <input type="hidden" name="venueId" value={venue.id} />
      <label
        htmlFor={`layout-${venue.id}`}
        style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#475569', whiteSpace: 'nowrap' }}
      >
        Menu layout
      </label>
      <select
        id={`layout-${venue.id}`}
        name="menuLayout"
        defaultValue={venue.layoutOverride ?? ''}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        style={{
          padding: '0.25rem 0.375rem',
          border: '1px solid #cbd5e1',
          borderRadius: 5,
          fontSize: '0.75rem',
          background: '#fff',
          color: '#0f172a',
          fontFamily: 'inherit',
        }}
      >
        <option value="">Use business setting ({venue.effectiveLayout})</option>
        {MENU_LAYOUTS.map((layout) => (
          <option key={layout} value={layout}>
            {layout} - {LAYOUT_LABELS[layout].split(' - ')[0]}
          </option>
        ))}
      </select>
      {pending && <span style={{ fontSize: '0.6875rem', color: '#64748b' }}>saving…</span>}
      {state.message !== null && (
        <span
          role="status"
          style={{
            fontSize: '0.6875rem',
            color: state.status === 'error' ? '#991b1b' : '#166534',
            maxWidth: '12rem',
          }}
        >
          {state.message}
        </span>
      )}
    </form>
  );
}

/**
 * Ask-the-guest-for-a-table toggle (client decision 2026-12-22).
 *
 * When on, the venue page asks the guest which table they are at before they order.
 * Its own form so its status message is not confused with the layout control's.
 */
function AskTableControl({ venue }: { venue: VenueView }) {
  const [state, action, pending] = useActionState(setAskTableOnScanAction, initialVenueState);

  return (
    <form action={action} style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
      <input type="hidden" name="venueId" value={venue.id} />
      <input type="hidden" name="askTableOnScan" value={venue.askTableOnScan ? 'false' : 'true'} />
      <button
        type="submit"
        disabled={pending}
        title="Ask guests to pick their table when they open this venue's page."
        style={{
          padding: '0.25rem 0.5rem',
          border: '1px solid #cbd5e1',
          borderRadius: 5,
          fontSize: '0.6875rem',
          fontWeight: 600,
          background: venue.askTableOnScan ? '#0f172a' : '#fff',
          color: venue.askTableOnScan ? '#fff' : '#0f172a',
          cursor: pending ? 'not-allowed' : 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        {pending ? '…' : venue.askTableOnScan ? 'Ask table: ON' : 'Ask table: OFF'}
      </button>
      {state.message !== null && (
        <span
          role="status"
          style={{
            fontSize: '0.6875rem',
            color: state.status === 'error' ? '#991b1b' : '#166534',
            maxWidth: '12rem',
          }}
        >
          {state.message}
        </span>
      )}
    </form>
  );
}

/**
 * The regenerate-QR control (FR-015).
 *
 * Its own form and action state because the surrounding toggle form is a different
 * action; sharing one would make the status message ambiguous between the two.
 */
function RegenerateQrForm({ servicePointId }: { servicePointId: string }) {
  const [state, action, pending] = useActionState(regenerateQrAction, initialVenueState);

  return (
    <form action={action} style={{ marginTop: '0.5rem' }}>
      <input type="hidden" name="servicePointId" value={servicePointId} />
      <button
        type="submit"
        disabled={pending}
        title="Issues a new QR. Any previously printed sticker for this table stops working."
        style={{
          padding: '0.25rem 0.5rem',
          background: '#fff',
          color: '#b45309',
          border: '1px solid #fde68a',
          borderRadius: 5,
          fontSize: '0.6875rem',
          fontWeight: 600,
          cursor: pending ? 'not-allowed' : 'pointer',
        }}
      >
        {pending ? '…' : 'Regenerate QR'}
      </button>
      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: '0.25rem 0 0',
            fontSize: '0.75rem',
            color: state.status === 'error' ? '#991b1b' : '#166534',
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

function VenueCard({ venue }: { venue: VenueView }) {
  const [adding, setAdding] = useState(false);
  const openCount = venue.points.filter((point) => point.status === 'active').length;

  return (
    <section
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        background: '#fff',
        overflow: 'hidden',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.75rem 1rem',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            {venue.name}
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 400, color: '#64748b' }}>
              {VENUE_KIND_LABELS[venue.kind]}
            </span>
          </h3>
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
            {venue.points.length} {venue.points.length === 1 ? 'point' : 'points'}
            {venue.points.length > 0 && ` · ${openCount} open for ordering`}
          </p>
          {venue.slug !== null && (
            <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
              Venue page:{' '}
              <code style={{ fontFamily: 'ui-monospace, monospace' }}>/v/{venue.slug}</code>
            </p>
          )}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <VenueLayoutControl venue={venue} />
          <AskTableControl venue={venue} />
          <button type="button" onClick={() => setAdding((value) => !value)} style={secondaryButtonStyle}>
            {adding ? 'Cancel' : 'Add table / room'}
          </button>
        </div>
      </header>

      {adding && <NewServicePointForm venueId={venue.id} onDone={() => setAdding(false)} />}

      {venue.points.length === 0 ? (
        <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: '#64748b' }}>
          No tables, rooms or courts yet. Add one to get its QR code.
        </p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {venue.points.map((point) => (
            <ServicePointRow key={point.id} point={point} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ServicePointRow({ point }: { point: ServicePointView }) {
  const [state, action, pending] = useActionState(toggleServicePointAction, initialVenueState);
  const [copied, setCopied] = useState(false);

  const isOpen = point.status === 'active';

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.875rem 1rem',
        borderTop: '1px solid #f1f5f9',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 16rem' }}>
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
          {point.label}
          <span style={{ marginLeft: '0.5rem' }}>
            <Chip tone={isOpen ? 'open' : 'closed'}>{isOpen ? 'Open' : 'Closed'}</Chip>
          </span>
          {point.capacity !== null && (
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', color: '#94a3b8', fontWeight: 400 }}>
              seats {point.capacity}
            </span>
          )}
        </p>
        <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
          {KIND_LABELS[point.kind]} · QR code below
        </p>

        <div
          style={{
            marginTop: '0.5rem',
            display: 'flex',
            gap: '0.375rem',
            alignItems: 'stretch',
            flexWrap: 'wrap',
          }}
        >
          <input
            readOnly
            value={point.url}
            aria-label={`QR link for ${point.label}`}
            onFocus={(event) => event.currentTarget.select()}
            style={{
              flex: '1 1 16rem',
              minWidth: 0,
              padding: '0.3125rem 0.4375rem',
              border: '1px solid #cbd5e1',
              borderRadius: 5,
              fontSize: '0.6875rem',
              fontFamily: 'ui-monospace, monospace',
              background: '#f8fafc',
            }}
          />
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(point.url).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
            style={smallButtonStyle}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
          <a href={point.url} target="_blank" rel="noreferrer" style={{ ...smallButtonStyle, textDecoration: 'none', display: 'inline-block' }}>
            Test
          </a>
        </div>

        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: '0.375rem 0 0',
              fontSize: '0.75rem',
              color: state.status === 'error' ? '#991b1b' : '#166534',
            }}
          >
            {state.message}
          </p>
        )}

        {/* FR-015: replace a damaged or leaked sticker. Invalidates the old token. */}
        <RegenerateQrForm servicePointId={point.id} />
      </div>

      <form action={action}>
        <input type="hidden" name="servicePointId" value={point.id} />
        <input type="hidden" name="activate" value={isOpen ? 'false' : 'true'} />
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.375rem 0.625rem',
            background: isOpen ? '#fff' : '#166534',
            color: isOpen ? '#991b1b' : '#fff',
            border: isOpen ? '1px solid #cbd5e1' : 'none',
            borderRadius: 6,
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: pending ? 'not-allowed' : 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {pending ? '…' : isOpen ? 'Close' : 'Open for ordering'}
        </button>
      </form>
    </li>
  );
}

function NewVenueForm({ onDone }: { onDone: () => void }) {
  const [state, action, pending] = useActionState(createVenueAction, initialVenueState);

  return (
    <form
      action={action}
      style={{
        display: 'grid',
        gap: '0.75rem',
        padding: '1rem',
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        background: '#fff',
      }}
    >
      {state.message !== null && (
        <p
          role="status"
          style={{ margin: 0, fontSize: '0.8125rem', color: state.status === 'error' ? '#991b1b' : '#166534' }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))' }}>
        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor="venue-name" style={labelStyle}>
            Venue name
          </label>
          <input
            id="venue-name"
            name="name"
            required
            placeholder="Main Restaurant"
            style={inputStyle(Boolean(state.fieldErrors['name']))}
          />
          {state.fieldErrors['name'] !== undefined && <p style={errorStyle}>{state.fieldErrors['name']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor="venue-kind" style={labelStyle}>
            Type
          </label>
          <select id="venue-kind" name="kind" required defaultValue="restaurant" style={inputStyle(Boolean(state.fieldErrors['kind']))}>
            {(Object.keys(VENUE_KIND_LABELS) as VenueKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {VENUE_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/*
        The address segment for this venue's own page: /<business>/v/<slug>. Optional; when
        left blank the server derives one from the name. Shown because an owner may want
        "restaurant" rather than the automatic "main-restaurant".
      */}
      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <label htmlFor="venue-slug" style={labelStyle}>
          Web address <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span>
        </label>
        <input
          id="venue-slug"
          name="slug"
          placeholder="restaurant"
          aria-describedby="venue-slug-hint"
          style={inputStyle(Boolean(state.fieldErrors['slug']))}
        />
        <p id="venue-slug-hint" style={{ margin: 0, fontSize: '0.75rem', color: '#64748b' }}>
          Lowercase letters, numbers and hyphens. Left blank, it is made from the name.
        </p>
        {state.fieldErrors['slug'] !== undefined && <p style={errorStyle}>{state.fieldErrors['slug']}</p>}
      </div>

      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <label htmlFor="venue-description" style={labelStyle}>
          About this venue <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span>
        </label>
        <textarea
          id="venue-description"
          name="description"
          rows={2}
          maxLength={280}
          placeholder="Smoky grills and cold drinks, served all day."
          style={{ ...inputStyle(Boolean(state.fieldErrors['description'])), resize: 'vertical' }}
        />
        {state.fieldErrors['description'] !== undefined && (
          <p style={errorStyle}>{state.fieldErrors['description']}</p>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <label htmlFor="venue-cover" style={labelStyle}>
          Cover photo <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span>
        </label>
        <input
          id="venue-cover"
          name="coverImageUrl"
          inputMode="url"
          placeholder="https://example.com/restaurant.jpg"
          style={inputStyle(Boolean(state.fieldErrors['coverImageUrl']))}
        />
        {state.fieldErrors['coverImageUrl'] !== undefined && (
          <p style={errorStyle}>{state.fieldErrors['coverImageUrl']}</p>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Adding…' : 'Add venue'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function NewServicePointForm({ venueId, onDone }: { venueId: string; onDone: () => void }) {
  const [state, action, pending] = useActionState(createServicePointAction, initialVenueState);

  return (
    <form
      action={action}
      style={{
        display: 'grid',
        gap: '0.75rem',
        padding: '1rem',
        borderBottom: '1px solid #f1f5f9',
        background: '#fbfdff',
      }}
    >
      <input type="hidden" name="venueId" value={venueId} />

      {state.message !== null && (
        <p
          role="status"
          style={{ margin: 0, fontSize: '0.8125rem', color: state.status === 'error' ? '#991b1b' : '#166534' }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(9rem, 1fr))' }}>
        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`label-${venueId}`} style={labelStyle}>
            Label
          </label>
          <input
            id={`label-${venueId}`}
            name="label"
            required
            placeholder="Table 4"
            style={inputStyle(Boolean(state.fieldErrors['label']))}
          />
          {state.fieldErrors['label'] !== undefined && <p style={errorStyle}>{state.fieldErrors['label']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`kind-${venueId}`} style={labelStyle}>
            Type
          </label>
          <select id={`kind-${venueId}`} name="kind" required defaultValue="table" style={inputStyle(false)}>
            {SERVICE_POINT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`capacity-${venueId}`} style={labelStyle}>
            Seats <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span>
          </label>
          <input
            id={`capacity-${venueId}`}
            name="capacity"
            inputMode="numeric"
            placeholder="4"
            style={inputStyle(Boolean(state.fieldErrors['capacity']))}
          />
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Adding…' : 'Add'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Done
        </button>
      </div>
    </form>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone: 'open' | 'closed' }) {
  const palette =
    tone === 'open'
      ? { background: '#f0fdf4', border: '#bbf7d0', color: '#166534' }
      : { background: '#f1f5f9', border: '#e2e8f0', color: '#475569' };

  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0.0625rem 0.375rem',
        fontSize: '0.6875rem',
        fontWeight: 600,
        borderRadius: 4,
        border: `1px solid ${palette.border}`,
        background: palette.background,
        color: palette.color,
        verticalAlign: 'middle',
      }}
    >
      {children}
    </span>
  );
}

const labelStyle: React.CSSProperties = { fontSize: '0.8125rem', fontWeight: 600 };
const errorStyle: React.CSSProperties = { margin: 0, fontSize: '0.75rem', color: '#dc2626' };

const primaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: '#2563eb',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
  justifySelf: 'start',
};

const secondaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: '#fff',
  color: '#0f172a',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const smallButtonStyle: React.CSSProperties = {
  padding: '0.3125rem 0.5rem',
  background: '#fff',
  color: '#334155',
  border: '1px solid #cbd5e1',
  borderRadius: 5,
  fontSize: '0.6875rem',
  fontWeight: 600,
  cursor: 'pointer',
};

function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.5rem 0.625rem',
    border: `1px solid ${invalid ? '#dc2626' : '#cbd5e1'}`,
    borderRadius: 6,
    fontSize: '0.875rem',
    width: '100%',
    fontFamily: 'inherit',
    background: '#fff',
  };
}
