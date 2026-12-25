'use client';

/**
 * Staff take an order for a guest (FR-023).
 *
 * ## Design decisions, and why
 *
 *   - **Table first.** A waiter arrives at a table knowing the number. Asking for it before
 *     the items means the order can never be filed against the wrong one, and it makes the
 *     "which table am I on?" question impossible to reach the kitchen.
 *   - **Tap to add, tap to change.** No dropdowns for the common case. An item with no
 *     variants or extras is added with one tap; anything more opens the same style of sheet
 *     the customer sees, so staff and guests are looking at identical choices.
 *   - **The running total is always on screen.** A waiter reading the total aloud to a guest
 *     must not have to scroll. It is the number the guest will be charged, recomputed by the
 *     server on submit.
 *   - **No prices are sent.** This component posts ids and quantities only. Every kobo is
 *     computed in `lib/place-order.ts`, shared with the customer path, so a waiter cannot
 *     discount by accident or by design.
 */

import { useActionState, useMemo, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { takeOrderAction, type TakeOrderState } from './take-order';

export interface TakeOrderPoint {
  readonly id: string;
  readonly label: string;
  readonly venueName: string;
  readonly status: string;
}

export interface TakeOrderItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceKobo: number | null;
  readonly unavailableReason: string | null;
  readonly variants: readonly {
    readonly id: string;
    readonly name: string;
    readonly priceDeltaKobo: number;
    readonly isDefault: boolean;
  }[];
  readonly modifierGroups: readonly {
    readonly id: string;
    readonly name: string;
    readonly minSelect: number;
    readonly maxSelect: number;
    readonly isRequired: boolean;
    readonly options: readonly {
      readonly id: string;
      readonly name: string;
      readonly priceDeltaKobo: number;
      readonly maxQuantity: number;
    }[];
  }[];
}

export interface TakeOrderCategory {
  readonly id: string;
  readonly name: string;
  readonly items: readonly TakeOrderItem[];
  /**
   * 0 for a top-level category, 1 for a sub-category (Drinks > Alcoholic).
   *
   * The waiter screen is a flat list of sections, so the depth is what indents a
   * sub-category under its parent instead of promoting it to a peer.
   */
  readonly depth?: number;
}

interface BasketLine {
  readonly key: string;
  readonly itemId: string;
  readonly name: string;
  readonly variantId: string | null;
  readonly variantName: string | null;
  readonly modifierIds: readonly string[];
  readonly modifierNames: readonly string[];
  readonly modifierQuantities: Readonly<Record<string, number>>;
  readonly quantity: number;
  readonly unitPriceKobo: number;
}

const INITIAL: TakeOrderState = {
  status: 'idle',
  message: null,
  errors: [],
  reference: null,
  totalFormatted: null,
};

export function TakeOrder({
  points,
  categories,
  serviceFeeKobo,
}: {
  points: readonly TakeOrderPoint[];
  categories: readonly TakeOrderCategory[];
  /** Shown so the waiter can answer "why is there a fee?" before the guest asks. */
  serviceFeeKobo: number;
}) {
  const [servicePointId, setServicePointId] = useState(points[0]?.id ?? '');
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [configuring, setConfiguring] = useState<TakeOrderItem | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [guestCount, setGuestCount] = useState('');
  const [notes, setNotes] = useState('');

  /*
   * One key per composed order. Regenerated after a successful send (below) so the next
   * order is a genuinely new one — reusing the key would make the server think it was a
   * double-tap and return the previous order instead of creating this one.
   */
  const [idempotencyKey, setIdempotencyKey] = useState(() => `staff-${Date.now()}`);

  const [state, formAction, pending] = useActionState(takeOrderAction, INITIAL);

  const subtotalKobo = useMemo(
    () => basket.reduce((sum, line) => sum + line.unitPriceKobo * line.quantity, 0),
    [basket],
  );
  const totalKobo = subtotalKobo + serviceFeeKobo;
  const itemCount = useMemo(() => basket.reduce((sum, line) => sum + line.quantity, 0), [basket]);

  function quickAdd(item: TakeOrderItem) {
    if (item.priceKobo === null) return;

    /*
     * Anything that needs a decision opens the sheet. Anything that does not is added
     * immediately — that is the difference between taking an order in 20 seconds and 60.
     */
    const needsChoice =
      item.variants.length > 0 ||
      item.modifierGroups.some((group) => group.options.length > 0);
    if (needsChoice) {
      setConfiguring(item);
      return;
    }

    append({
      key: `${item.id}:quick`,
      itemId: item.id,
      name: item.name,
      variantId: null,
      variantName: null,
      modifierIds: [],
      modifierNames: [],
      modifierQuantities: {},
      quantity: 1,
      unitPriceKobo: item.priceKobo,
    });
  }

  function append(line: BasketLine) {
    setBasket((previous) => {
      const existing = previous.find(
        (candidate) =>
          candidate.itemId === line.itemId &&
          candidate.variantId === line.variantId &&
          candidate.modifierIds.length === line.modifierIds.length &&
          candidate.modifierIds.every((id) => line.modifierIds.includes(id)),
      );
      if (existing) {
        return previous.map((candidate) =>
          candidate.key === existing.key
            ? { ...candidate, quantity: Math.min(99, candidate.quantity + line.quantity) }
            : candidate,
        );
      }
      return [...previous, line];
    });
    setConfiguring(null);
  }

  function changeQuantity(key: string, delta: number) {
    setBasket((previous) =>
      previous
        .map((line) => (line.key === key ? { ...line, quantity: line.quantity + delta } : line))
        .filter((line) => line.quantity > 0),
    );
  }

  function clearOrder() {
    setBasket([]);
    setCustomerName('');
    setGuestCount('');
    setNotes('');
    setIdempotencyKey(`staff-${Date.now()}`);
  }

  /*
   * Only ids and quantities cross the wire. The prices in `basket` are for the waiter's
   * eyes; the server recomputes and its number is the one stored.
   */
  const cartPayload = JSON.stringify(
    basket.map((line) => ({
      itemId: line.itemId,
      variantId: line.variantId,
      modifierIds: line.modifierIds,
      quantities: line.modifierQuantities,
      quantity: line.quantity,
    })),
  );

  if (state.status === 'ok') {
    return (
      <div style={{ display: 'grid', gap: '1rem', maxWidth: '32rem' }}>
        <div
          role="status"
          style={{
            padding: '1.25rem',
            background: 'var(--color-success-bg)',
            border: '1px solid var(--color-success-border)',
            borderRadius: 10,
          }}
        >
          <p style={{ margin: 0, fontWeight: 600, color: 'var(--color-success)' }}>{state.message}</p>
          <p
            style={{
              margin: '0.5rem 0 0',
              fontSize: '1.5rem',
              fontFamily: 'ui-monospace, monospace',
              color: '#14532d',
            }}
          >
            {state.reference}
          </p>
          {state.totalFormatted !== null && (
            <p style={{ margin: '0.25rem 0 0', color: 'var(--color-success)' }}>Total {state.totalFormatted}</p>
          )}
        </div>
        <button type="button" onClick={clearOrder} style={primaryButton}>
          Take another order
        </button>
        {/* A full reload shows the board, which now includes the order just taken. */}
        <a href="/console/orders" style={secondaryLink}>
          Back to the board
        </a>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {state.status === 'error' && state.errors.length > 0 && (
        <div
          role="alert"
          style={{
            padding: '0.75rem 1rem',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 8,
            fontSize: '0.875rem',
            color: 'var(--color-danger)',
          }}
        >
          <ul style={{ margin: 0, paddingLeft: '1.125rem' }}>
            {state.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Table first: the order cannot be filed against the wrong one. */}
      <div style={{ display: 'grid', gap: '0.375rem', minWidth: 0 }}>
        <label htmlFor="servicePointId" style={labelStyle}>
          Table
        </label>
        <select
          id="servicePointId"
          name="servicePointId"
          form="take-order-form"
          value={servicePointId}
          onChange={(event) => setServicePointId(event.target.value)}
          style={{ ...inputStyle, width: '100%', maxWidth: '22rem', minWidth: 0 }}
        >
          {points.map((point) => (
            <option key={point.id} value={point.id}>
              {point.venueName !== '' ? `${point.venueName} · ` : ''}
              {point.label}
              {point.status !== 'active' ? ' (closed)' : ''}
            </option>
          ))}
        </select>
      </div>

      <div style={{ display: 'grid', gap: '1.5rem', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {categories.map((category) => (
          <section key={category.id} style={{ marginLeft: (category.depth ?? 0) > 0 ? '1.25rem' : 0 }}>
            <h3
              style={{
                margin: '0 0 0.5rem',
                fontSize: (category.depth ?? 0) > 0 ? '0.8125rem' : '0.9375rem',
                fontWeight: (category.depth ?? 0) > 0 ? 600 : 700,
                color: (category.depth ?? 0) > 0 ? 'var(--color-text-subtle)' : 'var(--color-text)',
                letterSpacing: (category.depth ?? 0) > 0 ? '0.1em' : undefined,
                textTransform: (category.depth ?? 0) > 0 ? 'uppercase' : undefined,
              }}
            >
              {category.name}
            </h3>
            <ul
              style={{
                margin: 0,
                padding: 0,
                listStyle: 'none',
                display: 'grid',
                gap: '0.375rem',
                gridTemplateColumns: 'repeat(auto-fill, minmax(15rem, 1fr))',
              }}
            >
              {category.items.map((item) => {
                const unavailable = item.priceKobo === null;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => quickAdd(item)}
                      disabled={unavailable}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '0.625rem 0.75rem',
                        background: unavailable ? 'var(--color-bg)' : '#fff',
                        border: '1px solid var(--color-border)',
                        borderRadius: 8,
                        cursor: unavailable ? 'not-allowed' : 'pointer',
                        color: unavailable ? 'var(--color-text-subtle)' : 'var(--color-text)',
                        display: 'grid',
                        gap: '0.125rem',
                      }}
                    >
                      <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{item.name}</span>
                      <span style={{ fontSize: '0.75rem', color: unavailable ? 'var(--color-text-subtle)' : 'var(--color-text-subtle)' }}>
                        {unavailable ? 'Unavailable' : formatNaira(item.priceKobo)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {/* The order so far. Sticky, because the waiter reads the total to the guest. */}
      <section
        style={{
          border: '1px solid var(--color-border)',
          borderRadius: 10,
          background: '#fff',
          overflow: 'hidden',
        }}
      >
        <header
          style={{
            padding: '0.625rem 1rem',
            background: 'var(--color-bg)',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '0.9375rem' }}>
            This order
            <span style={{ marginLeft: '0.5rem', fontSize: '0.8125rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              {itemCount} {itemCount === 1 ? 'item' : 'items'}
            </span>
          </h3>
          {basket.length > 0 && (
            <button type="button" onClick={clearOrder} style={linkButton}>
              Clear
            </button>
          )}
        </header>

        {basket.length === 0 ? (
          <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
            Tap an item above to start. Items with choices will ask for them.
          </p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {basket.map((line) => (
              <li
                key={line.key}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  padding: '0.625rem 1rem',
                  borderBottom: '1px solid var(--color-border)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600 }}>{line.name}</p>
                  {(line.variantName !== null || line.modifierNames.length > 0) && (
                    <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                      {[line.variantName, ...line.modifierNames].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.375rem' }}>
                    <button
                      type="button"
                      onClick={() => changeQuantity(line.key, -1)}
                      aria-label={`Remove one ${line.name}`}
                      style={stepperButton}
                    >
                      −
                    </button>
                    <span style={{ fontSize: '0.875rem', minWidth: '1.25rem', textAlign: 'center' }}>
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeQuantity(line.key, 1)}
                      aria-label={`Add one ${line.name}`}
                      style={stepperButton}
                    >
                      +
                    </button>
                  </div>
                </div>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {formatNaira(line.unitPriceKobo * line.quantity)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <form
          id="take-order-form"
          action={formAction}
          style={{ display: 'grid', gap: '0.75rem', padding: '1rem' }}
        >
          <input type="hidden" name="servicePointId" value={servicePointId} />
          <input type="hidden" name="cart" value={cartPayload} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

          <div style={{ display: 'grid', gap: '0.25rem', fontSize: '0.875rem' }}>
            <Row label="Subtotal" value={formatNaira(subtotalKobo)} />
            {/*
              The fee only exists once there is something to charge it on. Showing
              "Service fee ₦50 / Total ₦50" against an empty order reads like the waiter is
              about to bill the guest fifty naira for nothing.
            */}
            {basket.length > 0 && serviceFeeKobo > 0 && (
              <Row label="Service fee" value={formatNaira(serviceFeeKobo)} />
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                paddingTop: '0.375rem',
                borderTop: '1px solid var(--color-border)',
                fontWeight: 700,
                fontSize: '1rem',
              }}
            >
              <span>Total</span>
              <span>{formatNaira(basket.length > 0 ? totalKobo : 0)}</span>
            </div>
          </div>

          <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))' }}>
            <div style={{ display: 'grid', gap: '0.25rem' }}>
              <label htmlFor="customerName" style={labelStyle}>
                Guest name
                <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}> (optional)</span>
              </label>
              <input
                id="customerName"
                name="customerName"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="e.g. Ada"
                style={inputStyle}
              />
            </div>
            <div style={{ display: 'grid', gap: '0.25rem' }}>
              <label htmlFor="guestCount" style={labelStyle}>
                Guests
                <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}> (optional)</span>
              </label>
              <input
                id="guestCount"
                name="guestCount"
                inputMode="numeric"
                value={guestCount}
                onChange={(event) => setGuestCount(event.target.value)}
                placeholder="e.g. 4"
                style={inputStyle}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor="notes" style={labelStyle}>
              Notes for the kitchen
              <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}> (optional)</span>
            </label>
            <input
              id="notes"
              name="notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="No pepper, one bill, birthday…"
              style={inputStyle}
            />
          </div>

          <button
            type="submit"
            disabled={pending || basket.length === 0 || servicePointId === ''}
            style={{
              padding: '0.875rem 1rem',
              background: pending || basket.length === 0 ? 'var(--color-text-subtle)' : 'var(--color-text)',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              fontSize: '1rem',
              fontWeight: 600,
              cursor: pending || basket.length === 0 ? 'not-allowed' : 'pointer',
            }}
          >
            {pending ? 'Sending…' : basket.length === 0 ? 'Send order' : `Send order · ${formatNaira(totalKobo)}`}
          </button>
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            The guest pays separately. Under this business&apos;s setting the kitchen only
            accepts the order once payment is recorded on the board.
          </p>
        </form>
      </section>

      {configuring !== null && (
        <ConfigureSheet
          item={configuring}
          onCancel={() => setConfiguring(null)}
          onAdd={append}
        />
      )}
    </div>
  );
}

/** Variant and modifier chooser, mirroring what the guest sees. */
function ConfigureSheet({
  item,
  onCancel,
  onAdd,
}: {
  item: TakeOrderItem;
  onCancel: () => void;
  onAdd: (line: BasketLine) => void;
}) {
  const [variantId, setVariantId] = useState<string | null>(
    item.variants.find((variant) => variant.isDefault)?.id ?? item.variants[0]?.id ?? null,
  );
  const [selected, setSelected] = useState<Record<string, number>>({});

  const variant = item.variants.find((candidate) => candidate.id === variantId) ?? null;

  const groupsSatisfied = item.modifierGroups.every(
    (group) => !group.isRequired || Object.values(selected).some(() => false) || countIn(group.id) >= group.minSelect,
  );

  function countIn(groupId: string): number {
    const group = item.modifierGroups.find((candidate) => candidate.id === groupId);
    if (!group) return 0;
    return group.options.reduce((sum, option) => sum + (selected[option.id] ?? 0), 0);
  }

  const extrasKobo = item.modifierGroups.reduce(
    (sum, group) =>
      sum +
      group.options.reduce(
        (groupSum, option) => groupSum + option.priceDeltaKobo * (selected[option.id] ?? 0),
        0,
      ),
    0,
  );

  const unitPriceKobo = (item.priceKobo ?? 0) + (variant?.priceDeltaKobo ?? 0) + extrasKobo;

  const modifierIds = Object.entries(selected)
    .filter(([, qty]) => qty > 0)
    .map(([id]) => id);

  const modifierNames = item.modifierGroups.flatMap((group) =>
    group.options
      .filter((option) => (selected[option.id] ?? 0) > 0)
      .map((option) => {
        const qty = selected[option.id] ?? 0;
        return qty > 1 ? `${option.name} ×${qty}` : option.name;
      }),
  );

  function bump(optionId: string, delta: number, max: number) {
    setSelected((previous) => {
      const current = previous[optionId] ?? 0;
      const cap = max <= 0 ? 999 : max;
      const next = Math.max(0, Math.min(cap, current + delta));
      return { ...previous, [optionId]: next };
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'flex-end',
        zIndex: 60,
      }}
    >
      <div
        style={{
          width: '100%',
          maxHeight: '88vh',
          overflowY: 'auto',
          background: '#fff',
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          padding: '1.25rem 1.25rem 1.5rem',
          display: 'grid',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>{item.name}</h3>
          <button type="button" onClick={onCancel} style={linkButton}>
            Cancel
          </button>
        </div>

        {item.variants.length > 0 && (
          <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
            <legend style={legendStyle}>Size</legend>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {item.variants.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setVariantId(option.id)}
                  aria-pressed={variantId === option.id}
                  style={chipButton(variantId === option.id)}
                >
                  {option.name}
                  {option.priceDeltaKobo !== 0 && (
                    <span style={{ marginLeft: '0.25rem', fontWeight: 400 }}>
                      {option.priceDeltaKobo > 0 ? '+' : '−'}
                      {formatNaira(Math.abs(option.priceDeltaKobo))}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {item.modifierGroups.map((group) => (
          <fieldset key={group.id} style={{ border: 'none', padding: 0, margin: 0 }}>
            <legend style={legendStyle}>
              {group.name}
              {group.isRequired && <span style={{ color: '#b91c1c' }}> *</span>}
              <span style={{ marginLeft: '0.375rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
                {group.maxSelect > 1 ? `up to ${group.maxSelect}` : 'choose one'}
              </span>
            </legend>
            <div style={{ display: 'grid', gap: '0.375rem' }}>
              {group.options.map((option) => {
                const qty = selected[option.id] ?? 0;
                return (
                  <div
                    key={option.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                      padding: '0.375rem 0.5rem',
                      border: `1px solid ${qty > 0 ? 'var(--color-text)' : 'var(--color-border)'}`,
                      borderRadius: 8,
                    }}
                  >
                    <span style={{ fontSize: '0.875rem' }}>
                      {option.name}
                      {option.priceDeltaKobo > 0 && (
                        <span style={{ marginLeft: '0.375rem', color: 'var(--color-text-subtle)', fontSize: '0.8125rem' }}>
                          +{formatNaira(option.priceDeltaKobo)}
                        </span>
                      )}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <button
                        type="button"
                        onClick={() => bump(option.id, -1, option.maxQuantity)}
                        aria-label={`Remove one ${option.name}`}
                        style={stepperButton}
                      >
                        −
                      </button>
                      <span style={{ fontSize: '0.875rem', minWidth: '1.25rem', textAlign: 'center' }}>
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => bump(option.id, 1, option.maxQuantity)}
                        aria-label={`Add one ${option.name}`}
                        style={stepperButton}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}

        <button
          type="button"
          disabled={!groupsSatisfied}
          onClick={() =>
            onAdd({
              key: `${item.id}:${variantId ?? 'none'}:${modifierIds.sort().join(',')}:${Date.now()}`,
              itemId: item.id,
              name: item.name,
              variantId,
              variantName: variant?.name ?? null,
              modifierIds,
              modifierNames,
              modifierQuantities: Object.fromEntries(
                Object.entries(selected).filter(([, qty]) => qty > 0),
              ),
              quantity: 1,
              unitPriceKobo,
            })
          }
          style={{
            padding: '0.75rem 1rem',
            background: groupsSatisfied ? 'var(--color-text)' : 'var(--color-text-subtle)',
            color: '#fff',
            border: 'none',
            borderRadius: 10,
            fontSize: '0.9375rem',
            fontWeight: 600,
            cursor: groupsSatisfied ? 'pointer' : 'not-allowed',
          }}
        >
          Add · {formatNaira(unitPriceKobo)}
        </button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)' }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

const labelStyle: React.CSSProperties = { fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-text)' };

const legendStyle: React.CSSProperties = {
  fontSize: '0.8125rem',
  fontWeight: 600,
  marginBottom: '0.375rem',
  padding: 0,
};

const inputStyle: React.CSSProperties = {
  padding: '0.5rem 0.625rem',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 8,
  fontSize: '0.875rem',
  fontFamily: 'inherit',
  background: '#fff',
  color: 'var(--color-text)',
};

const primaryButton: React.CSSProperties = {
  padding: '0.75rem 1rem',
  background: 'var(--color-text)',
  color: '#fff',
  border: 'none',
  borderRadius: 10,
  fontSize: '0.9375rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const secondaryLink: React.CSSProperties = {
  display: 'inline-block',
  padding: '0.625rem 1rem',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 10,
  color: 'var(--color-text)',
  textDecoration: 'none',
  fontSize: '0.875rem',
  fontWeight: 600,
  textAlign: 'center',
};

const linkButton: React.CSSProperties = {
  background: 'none',
  border: 'none',
  padding: 0,
  fontSize: '0.8125rem',
  color: 'var(--color-text-subtle)',
  cursor: 'pointer',
  textDecoration: 'underline',
};

const stepperButton: React.CSSProperties = {
  width: '1.75rem',
  height: '1.75rem',
  display: 'grid',
  placeItems: 'center',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 6,
  background: '#fff',
  fontSize: '1rem',
  lineHeight: 1,
  cursor: 'pointer',
  color: 'var(--color-text)',
};

function chipButton(active: boolean): React.CSSProperties {
  return {
    padding: '0.375rem 0.75rem',
    borderRadius: 999,
    border: `1px solid ${active ? 'var(--color-text)' : 'var(--color-border-strong)'}`,
    background: active ? 'var(--color-text)' : '#fff',
    color: active ? '#fff' : 'var(--color-text)',
    fontSize: '0.8125rem',
    fontWeight: 600,
    cursor: 'pointer',
  };
}
