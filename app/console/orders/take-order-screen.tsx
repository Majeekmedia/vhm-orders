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
      <div className="vhs-take">
        <div className="vhs-take-success" role="status">
          <p>{state.message}</p>
          <p className="vhs-take-ref">{state.reference}</p>
          {state.totalFormatted !== null && (
            <p>Total {state.totalFormatted}</p>
          )}
        </div>
        <button type="button" onClick={clearOrder} className="vhs-btn vhs-btn-primary">
          Take another order
        </button>
        {/* A full reload shows the board, which now includes the order just taken. */}
        <a href="/console/orders" className="vhs-btn vhs-btn-secondary">
          Back to the board
        </a>
      </div>
    );
  }

  return (
    <div className="vhs-take">
      {state.status === 'error' && state.errors.length > 0 && (
        <div className="vhs-take-errors" role="alert">
          <ul>
            {state.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Table first: the order cannot be filed against the wrong one. */}
      <div style={{ display: 'grid', gap: '0.375rem', minWidth: 0 }}>
        <label htmlFor="servicePointId" className="vhs-field">
          Table
        </label>
        <select
          id="servicePointId"
          name="servicePointId"
          form="take-order-form"
          value={servicePointId}
          onChange={(event) => setServicePointId(event.target.value)}
          className="vhs-input"
          style={{ maxWidth: '22rem', minWidth: 0 }}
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

      <div>
        {categories.map((category) => (
          <section
            key={category.id}
            className="vhs-cat"
            data-depth={(category.depth ?? 0) > 0 ? 'child' : 'top'}
            style={{ marginLeft: (category.depth ?? 0) > 0 ? '1.25rem' : 0 }}
          >
            <h3 className="vhs-cat-title">{category.name}</h3>
            <ul className="vhs-dish-grid">
              {category.items.map((item) => {
                const unavailable = item.priceKobo === null;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => quickAdd(item)}
                      disabled={unavailable}
                      className="vhs-dish"
                    >
                      <span className="vhs-dish-name">{item.name}</span>
                      <span className="vhs-dish-price">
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
      <section className="vhs-ticket">
        <header className="vhs-ticket-head">
          <h3>
            This order
            <span>
              {itemCount} {itemCount === 1 ? 'item' : 'items'}
            </span>
          </h3>
          {basket.length > 0 && (
            <button type="button" onClick={clearOrder} className="vhs-link-button">
              Clear
            </button>
          )}
        </header>

        {basket.length === 0 ? (
          <p className="vhs-ticket-empty">
            Tap an item above to start. Items with choices will ask for them.
          </p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {basket.map((line) => (
              <li key={line.key} className="vhs-ticket-line">
                <div style={{ minWidth: 0 }}>
                  <p>{line.name}</p>
                  {(line.variantName !== null || line.modifierNames.length > 0) && (
                    <p className="vhs-ticket-sub">
                      {[line.variantName, ...line.modifierNames].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  <div className="vhs-stepper">
                    <button
                      type="button"
                      onClick={() => changeQuantity(line.key, -1)}
                      aria-label={`Remove one ${line.name}`}
                    >
                      −
                    </button>
                    <span className="vhs-stepper-count">{line.quantity}</span>
                    <button
                      type="button"
                      onClick={() => changeQuantity(line.key, 1)}
                      aria-label={`Add one ${line.name}`}
                    >
                      +
                    </button>
                  </div>
                </div>
                <span className="vhs-line-total">
                  {formatNaira(line.unitPriceKobo * line.quantity)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <form id="take-order-form" action={formAction} className="vhs-ticket-form">
          <input type="hidden" name="servicePointId" value={servicePointId} />
          <input type="hidden" name="cart" value={cartPayload} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

          <div className="vhs-totals">
            <Row label="Subtotal" value={formatNaira(subtotalKobo)} />
            {/*
              The fee only exists once there is something to charge it on. Showing
              "Service fee ₦50 / Total ₦50" against an empty order reads like the waiter is
              about to bill the guest fifty naira for nothing.
            */}
            {basket.length > 0 && serviceFeeKobo > 0 && (
              <Row label="Service fee" value={formatNaira(serviceFeeKobo)} />
            )}
            <div className="vhs-total-row-final">
              <span>Total</span>
              <span className="tabular-nums">{formatNaira(basket.length > 0 ? totalKobo : 0)}</span>
            </div>
          </div>

          <div className="vhs-take-fields">
            <label htmlFor="customerName" className="vhs-field">
              Guest name <span className="vhs-hint">(optional)</span>
              <input
                id="customerName"
                name="customerName"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="e.g. Ada"
                className="vhs-input"
              />
            </label>
            <label htmlFor="guestCount" className="vhs-field">
              Guests <span className="vhs-hint">(optional)</span>
              <input
                id="guestCount"
                name="guestCount"
                inputMode="numeric"
                value={guestCount}
                onChange={(event) => setGuestCount(event.target.value)}
                placeholder="e.g. 4"
                className="vhs-input"
              />
            </label>
          </div>

          <label htmlFor="notes" className="vhs-field">
            Notes for the kitchen <span className="vhs-hint">(optional)</span>
            <input
              id="notes"
              name="notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="No pepper, one bill, birthday…"
              className="vhs-input"
            />
          </label>

          <button
            type="submit"
            className="vhs-send"
            disabled={pending || basket.length === 0 || servicePointId === ''}
          >
            {pending ? 'Sending…' : basket.length === 0 ? 'Send order' : `Send order · ${formatNaira(totalKobo)}`}
          </button>
          <p className="vhs-hint">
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
    <div className="vhs-sheet-scrim" role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="vhs-sheet">
        <div className="vhs-sheet-head">
          <h3>{item.name}</h3>
          <button type="button" onClick={onCancel} className="vhs-link-button">
            Cancel
          </button>
        </div>

        {item.variants.length > 0 && (
          <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
            <legend className="vhs-sheet-legend">Size</legend>
            <div className="vhs-chips">
              {item.variants.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setVariantId(option.id)}
                  aria-pressed={variantId === option.id}
                  className="vhs-chip"
                >
                  {option.name}
                  {option.priceDeltaKobo !== 0 && (
                    <span className="vhs-chip-delta">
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
            <legend className="vhs-sheet-legend">
              {group.name}
              {group.isRequired && <span className="vhs-req"> *</span>}
              <span className="vhs-optional">
                {group.maxSelect > 1 ? `up to ${group.maxSelect}` : 'choose one'}
              </span>
            </legend>
            <div style={{ display: 'grid', gap: '0.375rem' }}>
              {group.options.map((option) => {
                const qty = selected[option.id] ?? 0;
                return (
                  <div
                    key={option.id}
                    className="vhs-option"
                    data-selected={qty > 0}
                  >
                    <span className="vhs-option-name">
                      {option.name}
                      {option.priceDeltaKobo > 0 && (
                        <span className="vhs-option-delta">
                          +{formatNaira(option.priceDeltaKobo)}
                        </span>
                      )}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <div className="vhs-stepper" style={{ marginTop: 0 }}>
                        <button
                          type="button"
                          onClick={() => bump(option.id, -1, option.maxQuantity)}
                          aria-label={`Remove one ${option.name}`}
                        >
                          −
                        </button>
                        <span className="vhs-stepper-count">{qty}</span>
                        <button
                          type="button"
                          onClick={() => bump(option.id, 1, option.maxQuantity)}
                          aria-label={`Add one ${option.name}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}

        <button
          type="button"
          className="vhs-send"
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
        >
          Add · {formatNaira(unitPriceKobo)}
        </button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="vhs-total-row">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
