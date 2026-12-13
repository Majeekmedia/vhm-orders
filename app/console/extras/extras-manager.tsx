'use client';

/**
 * Extras availability screen.
 *
 * Each extra gets one switch. Turning it off removes it from every main dish it is
 * attached to, immediately — that is the whole point, and the reason it is one switch
 * rather than a per-dish setting. "We have run out of turkey" is a fact about turkey, not
 * about the four dishes that offer it.
 *
 * The quantity box shows `0` for unlimited. That is the default and what the client
 * asked for; a positive number is a deliberate owner-set limit.
 */

import { useActionState, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { setModifierLimitAction, toggleModifierAction } from './actions';
import { initialExtrasState } from './state';

export interface ExtraView {
  readonly id: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly maxQuantity: number;
  readonly isActive: boolean;
  /** How many dishes currently offer it — useful context before switching it off. */
  readonly attachedTo: number;
}

export interface ExtraGroupView {
  readonly id: string;
  readonly name: string;
  readonly isRequired: boolean;
  readonly minSelect: number;
  readonly maxSelect: number;
  readonly extras: readonly ExtraView[];
}

export function ExtrasManager({ groups }: { groups: readonly ExtraGroupView[] }) {
  const totalOptions = groups.reduce((sum, group) => sum + group.extras.length, 0);
  const offCount = groups.reduce(
    (sum, group) => sum + group.extras.filter((extra) => !extra.isActive).length,
    0,
  );

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <div>
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem' }}>
          Add-ons
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: '#64748b' }}>
            {totalOptions} options
            {offCount > 0 && ` · ${offCount} turned off`}
          </span>
        </h2>
        <p style={{ margin: 0, fontSize: '0.8125rem', color: '#64748b' }}>
          These appear under the dishes they belong to. Turn one off when you run out — it
          disappears from the menu straight away, and its price and position are kept for
          when it comes back.
        </p>
      </div>

      {groups.length === 0 && (
        <p style={{ fontSize: '0.875rem', color: '#475569' }}>
          No add-on groups yet. They are created on the menu screen.
        </p>
      )}

      {groups.map((group) => (
        <section
          key={group.id}
          style={{ border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff', overflow: 'hidden' }}
        >
          <header
            style={{
              padding: '0.75rem 1rem',
              background: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
            }}
          >
            <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>{group.name}</p>
            <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
              {group.isRequired
                ? `Required — guests must choose at least ${group.minSelect}`
                : 'Optional'}
              {group.maxSelect > 0 ? ` · up to ${group.maxSelect} different` : ' · no limit'}
            </p>
          </header>

          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {group.extras.map((extra) => (
              <ExtraRow key={extra.id} extra={extra} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ExtraRow({ extra }: { extra: ExtraView }) {
  const [toggleState, toggle, toggling] = useActionState(toggleModifierAction, initialExtrasState);
  const [limitState, setLimit, savingLimit] = useActionState(setModifierLimitAction, initialExtrasState);

  const [limitValue, setLimitValue] = useState(String(extra.maxQuantity));

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.75rem 1rem',
        borderTop: '1px solid #f1f5f9',
        opacity: extra.isActive ? 1 : 0.55,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 14rem' }}>
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
          {extra.name}
          <span style={{ marginLeft: '0.5rem', fontWeight: 400, color: '#475569' }}>
            +{formatNaira(extra.priceDeltaKobo)}
          </span>
          {!extra.isActive && (
            <span
              style={{
                marginLeft: '0.5rem',
                padding: '0.0625rem 0.375rem',
                fontSize: '0.6875rem',
                fontWeight: 600,
                borderRadius: 4,
                border: '1px solid #fecaca',
                background: '#fef2f2',
                color: '#991b1b',
              }}
            >
              Turned off
            </span>
          )}
        </p>
        <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
          {extra.attachedTo === 0
            ? 'Not attached to any dish yet'
            : `Offered on ${extra.attachedTo} ${extra.attachedTo === 1 ? 'dish' : 'dishes'}`}
        </p>

        {(toggleState.message !== null || limitState.message !== null) && (
          <p
            role="status"
            style={{
              margin: '0.25rem 0 0',
              fontSize: '0.75rem',
              color:
                toggleState.status === 'error' || limitState.status === 'error'
                  ? '#991b1b'
                  : '#166534',
            }}
          >
            {toggleState.message ?? limitState.message}
          </p>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        {/*
          Quantity allowance. `0` is unlimited, which is the default. Kept as a form so a
          manager can set a genuine limit ("only 2 turkey left") without losing the option.
        */}
        <form action={setLimit} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          <input type="hidden" name="modifierId" value={extra.id} />
          <label htmlFor={`limit-${extra.id}`} style={{ fontSize: '0.6875rem', color: '#64748b' }}>
            Max
          </label>
          <input
            id={`limit-${extra.id}`}
            name="maxQuantity"
            inputMode="numeric"
            value={limitValue}
            onChange={(event) => setLimitValue(event.target.value)}
            aria-describedby={`limit-hint-${extra.id}`}
            style={{
              width: '3.25rem',
              padding: '0.25rem 0.375rem',
              border: '1px solid #cbd5e1',
              borderRadius: 5,
              fontSize: '0.75rem',
              fontFamily: 'inherit',
              textAlign: 'center',
            }}
          />
          <button
            type="submit"
            disabled={savingLimit}
            style={{
              padding: '0.25rem 0.4375rem',
              background: '#fff',
              border: '1px solid #cbd5e1',
              borderRadius: 5,
              fontSize: '0.6875rem',
              fontWeight: 600,
              cursor: savingLimit ? 'not-allowed' : 'pointer',
            }}
          >
            {savingLimit ? '…' : 'Save'}
          </button>
          <span id={`limit-hint-${extra.id}`} style={{ fontSize: '0.625rem', color: '#94a3b8' }}>
            0 = no limit
          </span>
        </form>

        <form action={toggle}>
          <input type="hidden" name="modifierId" value={extra.id} />
          <input type="hidden" name="active" value={extra.isActive ? 'false' : 'true'} />
          <button
            type="submit"
            disabled={toggling}
            style={{
              padding: '0.375rem 0.625rem',
              background: extra.isActive ? '#fff' : '#166534',
              color: extra.isActive ? '#991b1b' : '#fff',
              border: extra.isActive ? '1px solid #fecaca' : 'none',
              borderRadius: 6,
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: toggling ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {toggling ? '…' : extra.isActive ? 'Turn off' : 'Turn on'}
          </button>
        </form>
      </div>
    </li>
  );
}
