'use client';

/**
 * Per-venue availability and pricing manager (FR-013).
 *
 * A venue picker at the top, then one row per dish for the chosen venue: an
 * offered/excluded choice and an optional venue price. Saving sends both at once;
 * `saveVenueMenuItemAction` translates that into the `venue_items` row (or deletes it
 * for "business price").
 */

import { useActionState, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { koboToNairaInput } from '@/lib/naira';
import { saveVenueMenuItemAction } from './actions';
import { initialVenueMenuState } from './state';

export interface VenueMenuDish {
  readonly id: string;
  readonly name: string;
  readonly basePriceKobo: number;
  readonly categoryName: string;
}

export interface VenueMenuVenue {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
  readonly overrides: readonly {
    readonly itemId: string;
    readonly offered: boolean;
    readonly priceOverrideKobo: number | null;
  }[];
}

export function VenueMenuManager({
  venues,
  dishes,
}: {
  venues: readonly VenueMenuVenue[];
  dishes: readonly VenueMenuDish[];
}) {
  const [venueId, setVenueId] = useState(venues[0]?.id ?? '');
  const venue = venues.find((candidate) => candidate.id === venueId) ?? venues[0];

  if (!venue) return null;

  const overrideFor = (itemId: string) =>
    venue.overrides.find((override) => override.itemId === itemId);

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600, maxWidth: '22rem' }}>
        Venue
        <select
          value={venue.id}
          onChange={(event) => setVenueId(event.target.value)}
          style={{
            padding: '0.5rem 0.625rem',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 6,
            fontSize: '0.875rem',
            background: '#ffffff',
            fontFamily: 'inherit',
          }}
        >
          {venues.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
              {candidate.isActive ? '' : ' (closed)'}
            </option>
          ))}
        </select>
      </label>

      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
        {dishes.map((dish) => {
          const override = overrideFor(dish.id);
          return (
            <DishRow
              key={`${venue.id}-${dish.id}`}
              venueId={venue.id}
              dish={dish}
              offered={override?.offered ?? true}
              priceOverrideKobo={override?.priceOverrideKobo ?? null}
            />
          );
        })}
      </ul>
    </div>
  );
}

function DishRow({
  venueId,
  dish,
  offered: initialOffered,
  priceOverrideKobo: initialPrice,
}: {
  venueId: string;
  dish: VenueMenuDish;
  offered: boolean;
  priceOverrideKobo: number | null;
}) {
  const [state, action, pending] = useActionState(saveVenueMenuItemAction, initialVenueMenuState);
  const [offered, setOffered] = useState(initialOffered);
  const [price, setPrice] = useState(
    initialPrice === null ? '' : koboToNairaInput(initialPrice),
  );

  return (
    <li
      style={{
        display: 'grid',
        gap: '0.5rem',
        padding: '0.75rem 0.875rem',
        border: '1px solid var(--color-border)',
        borderRadius: 8,
        background: '#ffffff',
      }}
    >
      <form action={action} style={{ display: 'grid', gap: '0.625rem' }}>
        <input type="hidden" name="venueId" value={venueId} />
        <input type="hidden" name="itemId" value={dish.id} />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div>
            <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>{dish.name}</p>
            <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
              {dish.categoryName} · business price {formatNaira(dish.basePriceKobo)}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem' }}>
              <input
                type="checkbox"
                name="offered"
                value="true"
                checked={offered}
                onChange={(event) => setOffered(event.target.checked)}
              />
              Offered here
            </label>
            {/* Present so an unchecked checkbox still submits a definite value. */}
            {!offered && <input type="hidden" name="offered" value="false" />}
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem' }}>
              Venue price ₦
              <input
                name="priceOverrideNaira"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder="same"
                inputMode="decimal"
                disabled={!offered}
                style={{
                  width: '7rem',
                  padding: '0.3rem 0.5rem',
                  border: `1px solid ${state.fieldErrors['priceOverride'] ? '#dc2626' : 'var(--color-border-strong)'}`,
                  borderRadius: 5,
                  fontSize: '0.8125rem',
                  fontFamily: 'inherit',
                }}
              />
            </label>
            <button
              type="submit"
              disabled={pending}
              style={{
                padding: '0.35rem 0.75rem',
                background: pending ? 'var(--color-text-subtle)' : 'var(--color-accent)',
                color: '#ffffff',
                border: 'none',
                borderRadius: 5,
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: pending ? 'not-allowed' : 'pointer',
              }}
            >
              {pending ? '…' : 'Save'}
            </button>
          </div>
        </div>

        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: 0,
              fontSize: '0.75rem',
              color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
            }}
          >
            {state.message}
          </p>
        )}
      </form>
    </li>
  );
}
