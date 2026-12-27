'use client';

/**
 * Variants editor (FR-011).
 *
 * Each dish is a row. A dish with no variants shows an "Add variant" control; a dish
 * with variants lists them with a default radio-style marker and a remove button.
 *
 * `priceDeltaKobo` is the difference from the dish's base price — the catalogue
 * resolver adds it to the base. A negative delta is allowed (a Half portion can be
 * cheaper than the base), which is why the input accepts a leading minus.
 */

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { formatNaira } from '@/lib/money';
import {
  createVariantAction,
  deleteVariantAction,
  setDefaultVariantAction,
} from './actions';
import { initialVariantState } from './state';

export interface VariantItemView {
  readonly id: string;
  readonly name: string;
  readonly basePriceKobo: number;
  readonly status: 'active' | 'hidden' | 'archived';
  readonly categoryName: string;
  readonly variants: readonly {
    readonly id: string;
    readonly name: string;
    readonly priceDeltaKobo: number;
    readonly isDefault: boolean;
    readonly sortOrder: number;
  }[];
}

export function VariantManager({ items }: { items: readonly VariantItemView[] }) {
  if (items.length === 0) {
    return (
      <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
        No dishes yet. A dish is added on the{' '}
        <Link href="/console/menu" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
          Menu
        </Link>{' '}
        page - then its variants can be added here, or straight from the dish on the menu.
      </p>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      {items.map((item) => (
        <ItemVariants key={item.id} item={item} />
      ))}
    </div>
  );
}

function ItemVariants({ item }: { item: VariantItemView }) {
  const [adding, setAdding] = useState(false);

  return (
    <section
      style={{
        border: '1px solid var(--color-border)',
        borderRadius: 10,
        background: '#ffffff',
        overflow: 'hidden',
        opacity: item.status === 'active' ? 1 : 0.65,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.75rem 1rem',
          background: 'var(--color-bg)',
          borderBottom: item.variants.length > 0 || adding ? '1px solid var(--color-border)' : 'none',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            {item.name}
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              {formatNaira(item.basePriceKobo)}
            </span>
          </h3>
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            {item.categoryName}
            {item.variants.length > 0
              ? ` · ${item.variants.length} ${item.variants.length === 1 ? 'variant' : 'variants'}`
              : ' · no variants (plain price)'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAdding((value) => !value)}
          style={{
            padding: '0.375rem 0.75rem',
            background: adding ? 'var(--color-border)' : '#ffffff',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 6,
            fontSize: '0.8125rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {adding ? 'Cancel' : 'Add variant'}
        </button>
      </header>

      {item.variants.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {item.variants.map((variant) => (
            <VariantRow key={variant.id} variant={variant} />
          ))}
        </ul>
      )}

      {adding && (
        <div style={{ borderTop: '1px solid var(--color-border)', padding: '1rem' }}>
          <AddVariantForm itemId={item.id} basePriceKobo={item.basePriceKobo} onDone={() => setAdding(false)} />
        </div>
      )}
    </section>
  );
}

function VariantRow({
  variant,
}: {
  variant: VariantItemView['variants'][number];
}) {
  const [deleteState, deleteAction, deleting] = useActionState(
    deleteVariantAction,
    initialVariantState,
  );
  const [defaultState, defaultAction, settingDefault] = useActionState(
    setDefaultVariantAction,
    initialVariantState,
  );

  const message = deleteState.message ?? defaultState.message;

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.625rem 1rem',
        borderTop: '1px solid var(--color-border)',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.9375rem', fontWeight: 600 }}>{variant.name}</span>
        {variant.isDefault && (
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 700,
              padding: '0.125rem 0.375rem',
              borderRadius: 4,
              background: 'var(--color-success-bg)',
              color: 'var(--color-accent)',
              border: '1px solid var(--color-success-border)',
            }}
          >
            Default
          </span>
        )}
        <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
          {variant.priceDeltaKobo === 0
            ? 'same price'
            : variant.priceDeltaKobo > 0
              ? `+${formatNaira(variant.priceDeltaKobo)}`
              : `-${formatNaira(Math.abs(variant.priceDeltaKobo))}`}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        {!variant.isDefault && (
          <form action={defaultAction}>
            <input type="hidden" name="variantId" value={variant.id} />
            <button
              type="submit"
              disabled={settingDefault}
              style={{
                padding: '0.25rem 0.5rem',
                background: '#ffffff',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 5,
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: settingDefault ? 'not-allowed' : 'pointer',
              }}
            >
              Make default
            </button>
          </form>
        )}
        <form action={deleteAction}>
          <input type="hidden" name="variantId" value={variant.id} />
          <button
            type="submit"
            disabled={deleting}
            style={{
              padding: '0.25rem 0.5rem',
              background: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger-border)',
              borderRadius: 5,
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--color-danger)',
              cursor: deleting ? 'not-allowed' : 'pointer',
            }}
          >
            {deleting ? '…' : 'Remove'}
          </button>
        </form>
      </div>

      {message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            width: '100%',
            fontSize: '0.75rem',
            color: deleteState.status === 'error' || defaultState.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {message}
        </p>
      )}
    </li>
  );
}

function AddVariantForm({
  itemId,
  basePriceKobo,
  onDone,
}: {
  itemId: string;
  basePriceKobo: number;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(createVariantAction, initialVariantState);
  const [delta, setDelta] = useState('');
  const [name, setName] = useState('');

  const hasErrors = Object.keys(state.fieldErrors).length > 0;

  return (
    <form action={action} style={{ display: 'grid', gap: '0.75rem', maxWidth: '28rem' }}>
      <input type="hidden" name="itemId" value={itemId} />

      {hasErrors && (
        <div
          role="alert"
          style={{
            padding: '0.625rem 0.75rem',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 6,
            fontSize: '0.8125rem',
            color: 'var(--color-danger)',
          }}
        >
          {Object.values(state.fieldErrors).map((error) => (
            <p key={error} style={{ margin: 0 }}>
              {error}
            </p>
          ))}
        </div>
      )}

      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Variant name
        <input
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Half / Full"
          required
          style={inputStyle(Boolean(state.fieldErrors['name']))}
        />
      </label>

      <label style={{ display: 'grid', gap: '0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>
        Price difference from {formatNaira(basePriceKobo)}
        <input
          name="priceDeltaNaira"
          value={delta}
          onChange={(event) => setDelta(event.target.value)}
          placeholder="0 for same price, 500 to add, -200 to subtract"
          inputMode="decimal"
          style={inputStyle(Boolean(state.fieldErrors['priceDelta']))}
        />
        <span style={{ fontWeight: 400, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
          Enter naira. Use a minus sign for a portion that costs less than the base price.
        </span>
      </label>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.4rem 0.85rem',
            background: pending ? 'var(--color-text-subtle)' : 'var(--color-accent)',
            color: '#ffffff',
            border: 'none',
            borderRadius: 6,
            fontSize: '0.8125rem',
            fontWeight: 600,
            cursor: pending ? 'not-allowed' : 'pointer',
          }}
        >
          {pending ? 'Saving…' : 'Add variant'}
        </button>
        {state.status === 'saved' && (
          <button
            type="button"
            onClick={onDone}
            style={{
              padding: '0.4rem 0.85rem',
              background: '#ffffff',
              border: '1px solid var(--color-border-strong)',
              borderRadius: 6,
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Done
          </button>
        )}
      </div>
    </form>
  );
}

function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.5rem 0.625rem',
    border: `1px solid ${invalid ? '#dc2626' : 'var(--color-border-strong)'}`,
    borderRadius: 6,
    fontSize: '0.875rem',
    fontFamily: 'inherit',
    width: '100%',
    boxSizing: 'border-box',
  };
}
