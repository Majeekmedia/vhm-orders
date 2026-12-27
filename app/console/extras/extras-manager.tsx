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
import Link from 'next/link';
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

export function ExtrasManager({
  groups,
  canOpenAddOnGroups,
}: {
  groups: readonly ExtraGroupView[];
  /** Whether the empty-state link to the Add-on groups page may be shown (`menu.edit`). */
  canOpenAddOnGroups: boolean;
}) {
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
          <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
            {totalOptions} options
            {offCount > 0 && ` · ${offCount} turned off`}
          </span>
        </h2>
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          These appear under the dishes they belong to. Turn one off when you run out — it
          disappears from the menu straight away, and its price and position are kept for
          when it comes back.
        </p>
      </div>

      {groups.length === 0 && (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          No add-on groups yet.{' '}
          {canOpenAddOnGroups ? (
            <>
              A group is built on the{' '}
              <Link href="/console/addons" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                Add-on groups
              </Link>{' '}
              page; its options can then be turned on and off here.
            </>
          ) : (
            'Ask the owner to create one on the Add-on groups page.'
          )}
        </p>
      )}

      {groups.map((group) => (
        <section
          key={group.id}
          style={{ border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff', overflow: 'hidden' }}
        >
          <header
            style={{
              padding: '0.75rem 1rem',
              background: 'var(--color-bg)',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>{group.name}</p>
            <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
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
        borderTop: '1px solid var(--color-border)',
        opacity: extra.isActive ? 1 : 0.55,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 14rem' }}>
        <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600 }}>
          {extra.name}
          <span style={{ marginLeft: '0.5rem', fontWeight: 400, color: 'var(--color-text-muted)' }}>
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
                border: '1px solid var(--color-danger-border)',
                background: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
              }}
            >
              Turned off
            </span>
          )}
        </p>
        <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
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
                  ? 'var(--color-danger)'
                  : 'var(--color-success)',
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
          <label htmlFor={`limit-${extra.id}`} style={{ fontSize: '0.6875rem', color: 'var(--color-text-subtle)' }}>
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
              border: '1px solid var(--color-border-strong)',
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
              border: '1px solid var(--color-border-strong)',
              borderRadius: 5,
              fontSize: '0.6875rem',
              fontWeight: 600,
              cursor: savingLimit ? 'not-allowed' : 'pointer',
            }}
          >
            {savingLimit ? '…' : 'Save'}
          </button>
          <span id={`limit-hint-${extra.id}`} style={{ fontSize: '0.625rem', color: 'var(--color-text-subtle)' }}>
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
              background: extra.isActive ? '#fff' : 'var(--color-success)',
              color: extra.isActive ? 'var(--color-danger)' : '#fff',
              border: extra.isActive ? '1px solid var(--color-danger-border)' : 'none',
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
