'use client';

/**
 * Add-on groups: create, add options, and choose which dishes they appear under.
 *
 * ## The question this screen answers
 *
 * "Do all add-ons show on all dishes?" — no, and this screen is where that is decided.
 * Each group has a list of dish checkboxes. Tick a dish and the group's options appear
 * under it; untick and they disappear. A drink stays unticked and therefore never offers
 * salad.
 *
 * ## Why groups rather than per-dish extras
 *
 * "Extra beef" is defined once and attached to four dishes. Changing its price updates
 * all four. Copying the option onto each dish would mean six places to get it wrong.
 */

import { useActionState, useState } from 'react';
import { formatNaira } from '@/lib/money';
import {
  addOptionAction,
  createAddOnGroupAction,
  deleteOptionAction,
  toggleGroupOnItemAction,
} from './actions';
import { initialAddOnState } from './state';

export interface AddOnOptionView {
  readonly id: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly maxQuantity: number;
  readonly isActive: boolean;
}

export interface AddOnGroupView {
  readonly id: string;
  readonly name: string;
  readonly isRequired: boolean;
  readonly minSelect: number;
  readonly maxSelect: number;
  readonly options: readonly AddOnOptionView[];
  /** Ids of dishes this group is currently attached to. */
  readonly attachedItemIds: readonly string[];
}

export interface DishView {
  readonly id: string;
  readonly name: string;
  readonly categoryName: string;
  readonly status: string;
}

export function AddOnManager({
  groups,
  dishes,
}: {
  groups: readonly AddOnGroupView[];
  dishes: readonly DishView[];
}) {
  const [creating, setCreating] = useState(groups.length === 0);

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
        <div>
          <h2 style={{ margin: 0, fontSize: '1.125rem' }}>
            Add-on groups
            <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              {groups.length}
            </span>
          </h2>
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
            A group is a reusable list of extras. Tick the dishes it belongs to — it will
            not appear anywhere else.
          </p>
        </div>
        {!creating && (
          <button type="button" onClick={() => setCreating(true)} style={primaryButtonStyle}>
            New group
          </button>
        )}
      </div>

      {creating && <NewGroupForm onDone={() => setCreating(false)} />}

      {groups.length === 0 && !creating && (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          No add-on groups yet. Create one — for example “Choose your sides” or “Make it a
          feast”.
        </p>
      )}

      {groups.map((group) => (
        <GroupCard key={group.id} group={group} dishes={dishes} />
      ))}
    </div>
  );
}

function GroupCard({ group, dishes }: { group: AddOnGroupView; dishes: readonly DishView[] }) {
  const [addingOption, setAddingOption] = useState(false);
  const [showDishes, setShowDishes] = useState(false);

  const attachedCount = group.attachedItemIds.length;

  return (
    <section
      style={{ border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff', overflow: 'hidden' }}
    >
      <header
        style={{
          padding: '0.75rem 1rem',
          background: 'var(--color-bg)',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: '0.75rem',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <p style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
            {group.name}
            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              {group.options.length} {group.options.length === 1 ? 'option' : 'options'}
            </span>
          </p>
          <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            {group.isRequired
              ? `Required · guests choose at least ${group.minSelect}`
              : 'Optional'}
            {group.maxSelect > 0 ? ` · up to ${group.maxSelect} different` : ' · no limit'}
            {' · '}
            {attachedCount === 0
              ? 'not on any dish yet'
              : `on ${attachedCount} ${attachedCount === 1 ? 'dish' : 'dishes'}`}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setShowDishes((value) => !value)} style={smallButtonStyle}>
            {showDishes ? 'Hide dishes' : 'Choose dishes'}
          </button>
          <button type="button" onClick={() => setAddingOption((value) => !value)} style={smallButtonStyle}>
            {addingOption ? 'Cancel' : 'Add option'}
          </button>
        </div>
      </header>

      {showDishes && <DishPicker group={group} dishes={dishes} />}

      {addingOption && <NewOptionForm groupId={group.id} onDone={() => setAddingOption(false)} />}

      {group.options.length === 0 ? (
        <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
          No options yet. Add one — for example “Extra beef, +₦1,500”.
        </p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {group.options.map((option) => (
            <OptionRow key={option.id} option={option} />
          ))}
        </ul>
      )}

      {attachedCount === 0 && group.options.length > 0 && (
        <p
          style={{
            margin: 0,
            padding: '0.625rem 1rem',
            background: 'var(--color-warning-bg)',
            borderTop: '1px solid var(--color-warning-border)',
            fontSize: '0.8125rem',
            color: 'var(--color-warning)',
          }}
        >
          This group is not attached to any dish, so customers see none of these options
          yet. Use <strong>Choose dishes</strong> above.
        </p>
      )}
    </section>
  );
}

/** Which dishes this group appears under. */
function DishPicker({ group, dishes }: { group: AddOnGroupView; dishes: readonly DishView[] }) {
  const [state, action, pending] = useActionState(toggleGroupOnItemAction, initialAddOnState);

  const byCategory = new Map<string, DishView[]>();
  for (const dish of dishes) {
    const list = byCategory.get(dish.categoryName) ?? [];
    list.push(dish);
    byCategory.set(dish.categoryName, list);
  }

  return (
    <div style={{ padding: '0.875rem 1rem', borderBottom: '1px solid var(--color-border)', background: 'var(--color-surface-tint)' }}>
      <p style={{ margin: '0 0 0.625rem', fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
        Tick the dishes that should offer <strong>{group.name}</strong>. Everything unticked
        will not show these options.
      </p>

      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: '0 0 0.625rem',
            fontSize: '0.75rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '0.75rem' }}>
        {[...byCategory.entries()].map(([categoryName, categoryDishes]) => (
          <div key={categoryName}>
            <p style={{ margin: '0 0 0.25rem', fontSize: '0.6875rem', fontWeight: 600, color: 'var(--color-text-subtle)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {categoryName}
            </p>
            <div style={{ display: 'grid', gap: '0.25rem' }}>
              {categoryDishes.map((dish) => {
                const attached = group.attachedItemIds.includes(dish.id);

                return (
                  <form key={dish.id} action={action}>
                    <input type="hidden" name="itemId" value={dish.id} />
                    <input type="hidden" name="groupId" value={group.id} />
                    <input type="hidden" name="attach" value={attached ? 'false' : 'true'} />
                    <button
                      type="submit"
                      disabled={pending}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        width: '100%',
                        padding: '0.4375rem 0.625rem',
                        background: attached ? 'var(--color-success-bg)' : '#fff',
                        border: `1px solid ${attached ? 'var(--color-success-border)' : 'var(--color-border)'}`,
                        borderRadius: 6,
                        fontSize: '0.8125rem',
                        cursor: pending ? 'not-allowed' : 'pointer',
                        textAlign: 'left',
                        color: 'var(--color-text)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 4,
                          border: `1px solid ${attached ? 'var(--color-accent)' : 'var(--color-border-strong)'}`,
                          background: attached ? 'var(--color-accent)' : '#fff',
                          color: '#fff',
                          fontSize: '0.6875rem',
                          lineHeight: '16px',
                          textAlign: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {attached ? '✓' : ''}
                      </span>
                      <span style={{ flex: 1 }}>{dish.name}</span>
                      {dish.status !== 'active' && (
                        <span style={{ fontSize: '0.6875rem', color: 'var(--color-text-subtle)' }}>hidden</span>
                      )}
                    </button>
                  </form>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function OptionRow({ option }: { option: AddOnOptionView }) {
  const [state, action, pending] = useActionState(deleteOptionAction, initialAddOnState);

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.625rem 1rem',
        borderTop: '1px solid var(--color-border)',
        opacity: option.isActive ? 1 : 0.55,
      }}
    >
      <div>
        <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600 }}>
          {option.name}
          <span style={{ marginLeft: '0.5rem', fontWeight: 400, color: 'var(--color-text-muted)' }}>
            +{formatNaira(option.priceDeltaKobo)}
          </span>
          {!option.isActive && (
            <span style={{ marginLeft: '0.5rem', fontSize: '0.6875rem', color: 'var(--color-danger)', fontWeight: 600 }}>
              turned off
            </span>
          )}
        </p>
        <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
          {option.maxQuantity === 0 ? 'No quantity limit' : `Up to ${option.maxQuantity} per order`}
        </p>
        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: '0.25rem 0 0',
              fontSize: '0.75rem',
              color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
            }}
          >
            {state.message}
          </p>
        )}
      </div>

      <form action={action}>
        <input type="hidden" name="modifierId" value={option.id} />
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.25rem 0.5rem',
            background: '#fff',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 5,
            fontSize: '0.6875rem',
            fontWeight: 600,
            color: 'var(--color-danger)',
            cursor: pending ? 'not-allowed' : 'pointer',
          }}
        >
          {pending ? '…' : 'Delete'}
        </button>
      </form>
    </li>
  );
}

function NewGroupForm({ onDone }: { onDone: () => void }) {
  const [state, action, pending] = useActionState(createAddOnGroupAction, initialAddOnState);
  const [required, setRequired] = useState(false);

  return (
    <form
      action={action}
      style={{ display: 'grid', gap: '0.75rem', padding: '1rem', border: '1px solid var(--color-border)', borderRadius: 10, background: '#fff' }}
    >
      {state.message !== null && (
        <p
          role="status"
          style={{ margin: 0, fontSize: '0.8125rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(10rem, 1fr))' }}>
        <div style={{ display: 'grid', gap: '0.25rem', gridColumn: '1 / -1' }}>
          <label htmlFor="group-name" style={labelStyle}>
            Group name
          </label>
          <input
            id="group-name"
            name="name"
            required
            placeholder="Choose your sides"
            style={inputStyle(Boolean(state.fieldErrors['name']))}
          />
          {state.fieldErrors['name'] !== undefined && <p style={errorStyle}>{state.fieldErrors['name']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor="group-min" style={labelStyle}>
            Minimum
          </label>
          <input id="group-min" name="minSelect" inputMode="numeric" defaultValue="0" style={inputStyle(Boolean(state.fieldErrors['minSelect']))} />
          {state.fieldErrors['minSelect'] !== undefined && <p style={errorStyle}>{state.fieldErrors['minSelect']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor="group-max" style={labelStyle}>
            Max different <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>(0 = no limit)</span>
          </label>
          <input id="group-max" name="maxSelect" inputMode="numeric" defaultValue="0" style={inputStyle(Boolean(state.fieldErrors['maxSelect']))} />
          {state.fieldErrors['maxSelect'] !== undefined && <p style={errorStyle}>{state.fieldErrors['maxSelect']}</p>}
        </div>
      </div>

      <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.8125rem' }}>
        <input
          type="checkbox"
          name="isRequired"
          value="true"
          checked={required}
          onChange={(event) => setRequired(event.target.checked)}
        />
        Guests must choose (a required group)
      </label>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Creating…' : 'Create group'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function NewOptionForm({ groupId, onDone }: { groupId: string; onDone: () => void }) {
  const [state, action, pending] = useActionState(addOptionAction, initialAddOnState);

  return (
    <form
      action={action}
      style={{ display: 'grid', gap: '0.75rem', padding: '1rem', background: 'var(--color-surface-tint)', borderBottom: '1px solid var(--color-border)' }}
    >
      <input type="hidden" name="groupId" value={groupId} />

      {state.message !== null && (
        <p
          role="status"
          style={{ margin: 0, fontSize: '0.8125rem', color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(9rem, 1fr))' }}>
        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`opt-name-${groupId}`} style={labelStyle}>
            Option
          </label>
          <input
            id={`opt-name-${groupId}`}
            name="name"
            required
            placeholder="Extra beef"
            style={inputStyle(Boolean(state.fieldErrors['name']))}
          />
          {state.fieldErrors['name'] !== undefined && <p style={errorStyle}>{state.fieldErrors['name']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`opt-price-${groupId}`} style={labelStyle}>
            Extra charge (₦)
          </label>
          <input
            id={`opt-price-${groupId}`}
            name="priceNaira"
            required
            inputMode="decimal"
            placeholder="1500"
            style={inputStyle(Boolean(state.fieldErrors['priceNaira']))}
          />
          {state.fieldErrors['priceNaira'] !== undefined && <p style={errorStyle}>{state.fieldErrors['priceNaira']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`opt-limit-${groupId}`} style={labelStyle}>
            Max per order <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>(0 = no limit)</span>
          </label>
          <input
            id={`opt-limit-${groupId}`}
            name="maxQuantity"
            inputMode="numeric"
            defaultValue="0"
            style={inputStyle(Boolean(state.fieldErrors['maxQuantity']))}
          />
          {state.fieldErrors['maxQuantity'] !== undefined && <p style={errorStyle}>{state.fieldErrors['maxQuantity']}</p>}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Adding…' : 'Add option'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Done
        </button>
      </div>
    </form>
  );
}

const labelStyle: React.CSSProperties = { fontSize: '0.8125rem', fontWeight: 600 };
const errorStyle: React.CSSProperties = { margin: 0, fontSize: '0.75rem', color: '#dc2626' };

const primaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: 'var(--color-accent)',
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
  color: 'var(--color-text)',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const smallButtonStyle: React.CSSProperties = {
  padding: '0.3125rem 0.5625rem',
  background: '#fff',
  color: '#334155',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 5,
  fontSize: '0.75rem',
  fontWeight: 600,
  cursor: 'pointer',
};

function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.5rem 0.625rem',
    border: `1px solid ${invalid ? '#dc2626' : 'var(--color-border-strong)'}`,
    borderRadius: 6,
    fontSize: '0.875rem',
    width: '100%',
    fontFamily: 'inherit',
    background: '#fff',
  };
}
