'use client';

/**
 * The item panel: everything about one menu item in one place.
 *
 * ## Why this exists (client feedback, 2026-12-27)
 *
 * The owner's complaint, verbatim:
 *
 * > "alex complained about not being able to edit, delete manage menu items,
 * > categories and even variants of menu items, particularly he didnt see where to
 * > add the variants after adding the menu item only to notice he has to go back to
 * > the console and click on variants link which is standing on its own, he prefers
 * > as he adds the items he should be able to manage the item by probably clicking
 * > through the item and seeing all available options to manage the item, edit,
 * > delete, add variants and the rest instead of having to seperately go elsewhere
 * > after adding the items"
 *
 * Before this panel, a dish's life was spread over four screens: `/console/menu` to
 * add it, `/console/variants` to add Full/Half, `/console/addons` to attach extras,
 * and `/console/stock` to count it. After adding a dish the owner had no way to edit
 * it at all — `updateItemAction` existed but no screen called it.
 *
 * So: click the dish, and everything about it is here - edit, variants, add-ons,
 * stock, hide, archive, delete. The other screens still work; they are simply no
 * longer the only way in.
 *
 * ## Why the panels are rendered by the page, not fetched here
 *
 * A server action cannot render a server component, and re-fetching on open would
 * mean the console flash-loads every time a row is clicked. The menu page already
 * queries the categories and items; it now loads the per-item variants, supplier
 * groups and capabilities in the same pass and hands them to the panel as props.
 */

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { formatNaira } from '@/lib/money';
import { koboToNairaInput } from '@/lib/naira';
import {
  adjustStockAction,
  archiveItemAction,
  deleteItemAction,
  setStockTrackingAction,
  toggleItemStatusAction,
  updateItemAction,
} from './actions';
import {
  createVariantAction,
  deleteVariantAction,
  setDefaultVariantAction,
  updateVariantAction,
  type VariantActionState,
} from '../variants/actions';
import { toggleGroupOnItemAction, type AddOnState } from '../addons/actions';
import { initialMenuState } from './state';
import { initialVariantState } from '../variants/state';
import { initialAddOnState } from '../addons/state';
import {
  Badge,
  DangerButton,
  FormError,
  FormResult,
  SmallButton,
  errorStyle,
  hintStyle,
  inputStyle,
  labelStyle,
  parsePreview,
  primaryButtonStyle,
  secondaryButtonStyle,
} from './ui';
import type { MenuItemView, MenuStation } from './menu-types';

/** Inline link inside explanatory copy. */
const linkStyle: React.CSSProperties = {
  color: 'var(--color-accent)',
  fontWeight: 600,
};

/** One attached add-on group, with whether the dish has it. */
export interface ItemGroupView {
  readonly id: string;
  readonly name: string;
  readonly optionCount: number;
  readonly attached: boolean;
}

/** A permission-filtered link to another console page, resolved on the server. */
export interface MenuPageLink {
  readonly href: string;
  readonly label: string;
}

export interface ItemPanelProps {
  readonly item: MenuItemView;
  /** Every non-archived category, so the item can be moved between them. */
  readonly categories: readonly { readonly id: string; readonly name: string; readonly parentName: string | null }[];
  readonly stations: readonly MenuStation[];
  /** `stock.adjust` — stock tracking and adjustments inside the panel. */
  readonly canAdjustStock: boolean;
  readonly variants: MenuItemView['variants'];
  readonly addOnGroups: readonly ItemGroupView[];
  /** Where add-on groups are built, if this member may open the page. */
  readonly addOnPageLink: MenuPageLink | null;
  /** Where an option is switched on or off, if this member may open the page. */
  readonly extrasPageLink: MenuPageLink | null;
  readonly onClose: () => void;
}

/**
 * The panel body. Rendered inside the row that was clicked, so the owner never loses
 * the place in the menu they were looking at.
 */
export function ItemPanel({
  item,
  categories,
  stations,
  canAdjustStock,
  variants,
  addOnGroups,
  addOnPageLink,
  extrasPageLink,
  onClose,
}: ItemPanelProps) {
  const [tab, setTab] = useState<'edit' | 'variants' | 'addons' | 'stock' | 'danger'>('edit');

  const tabs: { key: typeof tab; label: string; count?: number }[] = [
    { key: 'edit', label: 'Edit' },
    { key: 'variants', label: 'Variants', count: variants.length },
    { key: 'addons', label: 'Add-ons', count: addOnGroups.filter((group) => group.attached).length },
    ...(canAdjustStock ? [{ key: 'stock' as const, label: 'Stock' }] : []),
    { key: 'danger', label: 'Hide / delete' },
  ];

  return (
    <div
      style={{
        display: 'grid',
        gap: '0.75rem',
        padding: '0.75rem 1rem 1rem',
        background: 'var(--color-bg)',
        borderTop: '1px solid var(--color-border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }} role="tablist" aria-label={`Manage ${item.name}`}>
          {tabs.map((entry) => (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={tab === entry.key}
              onClick={() => setTab(entry.key)}
              style={{
                padding: '0.375rem 0.625rem',
                background: tab === entry.key ? 'var(--color-text)' : '#ffffff',
                color: tab === entry.key ? '#ffffff' : 'var(--color-text)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 6,
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {entry.label}
              {typeof entry.count === 'number' && entry.count > 0 && (
                <span style={{ marginLeft: '0.375rem', fontWeight: 400 }}>{entry.count}</span>
              )}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} style={{ ...secondaryButtonStyle, padding: '0.25rem 0.5rem', fontSize: '0.8125rem' }}>
          Close
        </button>
      </div>

      {tab === 'edit' && (
        <EditTab item={item} categories={categories} stations={stations} />
      )}
      {tab === 'variants' && <VariantsTab item={item} variants={variants} />}
      {tab === 'addons' && (
        <AddOnsTab
          item={item}
          groups={addOnGroups}
          addOnPageLink={addOnPageLink}
          extrasPageLink={extrasPageLink}
        />
      )}
      {tab === 'stock' && canAdjustStock && <StockTab item={item} />}
      {tab === 'danger' && <DangerTab item={item} />}
    </div>
  );
}

// ── Edit ──────────────────────────────────────────────────────────────────

function EditTab({
  item,
  categories,
  stations,
}: {
  item: MenuItemView;
  categories: readonly { readonly id: string; readonly name: string; readonly parentName: string | null }[];
  stations: readonly MenuStation[];
}) {
  const [state, action, pending] = useActionState(updateItemAction, initialMenuState);
  const [price, setPrice] = useState(koboToNairaInput(item.priceKobo));
  const preview = parsePreview(price);

  return (
    <form action={action} style={{ display: 'grid', gap: '0.75rem' }}>
      <input type="hidden" name="itemId" value={item.id} />

      <FormError message={Object.keys(state.fieldErrors).length > 0 ? state.message : null} />

      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))' }}>
        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`edit-name-${item.id}`} style={labelStyle}>Item name</label>
          <input
            id={`edit-name-${item.id}`}
            name="name"
            defaultValue={item.name}
            required
            aria-invalid={state.fieldErrors['name'] ? true : undefined}
            style={inputStyle(Boolean(state.fieldErrors['name']))}
          />
          {state.fieldErrors['name'] !== undefined && <p style={errorStyle}>{state.fieldErrors['name']}</p>}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`edit-price-${item.id}`} style={labelStyle}>Price (₦)</label>
          <input
            id={`edit-price-${item.id}`}
            name="priceNaira"
            inputMode="decimal"
            required
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            aria-invalid={state.fieldErrors['priceNaira'] ? true : undefined}
            style={inputStyle(Boolean(state.fieldErrors['priceNaira']))}
          />
          {state.fieldErrors['priceNaira'] !== undefined ? (
            <p style={errorStyle}>{state.fieldErrors['priceNaira']}</p>
          ) : (
            <p style={hintStyle}>
              {preview === null ? 'Enter naira, e.g. 2500 or 2500.50' : `Customers see ${preview}`}
            </p>
          )}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`edit-category-${item.id}`} style={labelStyle}>Category</label>
          <select
            id={`edit-category-${item.id}`}
            name="categoryId"
            defaultValue={item.categoryId}
            style={inputStyle(Boolean(state.fieldErrors['categoryId']))}
          >
            {/*
              Sub-categories are indented, not hidden: moving a dish into "Drinks >
              Alcoholic" is a normal thing to want, and an option list that omitted
              them would make the visible menu structure un-editable.
            */}
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.parentName === null ? category.name : `${category.parentName}  ›  ${category.name}`}
              </option>
            ))}
          </select>
          {state.fieldErrors['categoryId'] !== undefined && <p style={errorStyle}>{state.fieldErrors['categoryId']}</p>}
        </div>

        {stations.length > 0 && (
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor={`edit-station-${item.id}`} style={labelStyle}>Prepared at</label>
            <select
              id={`edit-station-${item.id}`}
              name="stationId"
              defaultValue={item.stationId ?? ''}
              style={inputStyle(Boolean(state.fieldErrors['stationId']))}
            >
              <option value="">No station</option>
              {stations.map((station) => (
                <option key={station.id} value={station.id}>{station.name}</option>
              ))}
            </select>
            {state.fieldErrors['stationId'] !== undefined && <p style={errorStyle}>{state.fieldErrors['stationId']}</p>}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <label htmlFor={`edit-desc-${item.id}`} style={labelStyle}>
          Description <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>(optional)</span>
        </label>
        <input
          id={`edit-desc-${item.id}`}
          name="description"
          defaultValue={item.description}
          style={inputStyle(Boolean(state.fieldErrors['description']))}
        />
        {state.fieldErrors['description'] !== undefined && <p style={errorStyle}>{state.fieldErrors['description']}</p>}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Saving…' : 'Save changes'}
        </button>
        <FormResult status={state.status} message={state.status === 'saved' ? state.message : null} />
      </div>
    </form>
  );
}

// ── Variants ──────────────────────────────────────────────────────────────

function VariantsTab({
  item,
  variants,
}: {
  item: MenuItemView;
  variants: MenuItemView['variants'];
}) {
  return (
    <div style={{ display: 'grid', gap: '0.75rem' }}>
      <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
        {variants.length === 0
          ? 'No variants yet. Add options such as “Full” and “Half” - the customer then has to choose one.'
          : 'A customer must choose exactly one of these when they order this item. The default is pre-selected.'}
      </p>

      {variants.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
          {variants.map((variant) => (
            <VariantRow key={variant.id} variant={variant} />
          ))}
        </ul>
      )}

      <AddVariantForm itemId={item.id} />
    </div>
  );
}

function VariantRow({
  variant,
}: {
  variant: MenuItemView['variants'][number];
}) {
  const [editing, setEditing] = useState(false);
  const [saveState, saveAction, saving] = useActionState(updateVariantAction, initialVariantState);
  const [deleteState, deleteAction, deleting] = useActionState(deleteVariantAction, initialVariantState);
  const [defaultState, defaultAction, makingDefault] = useActionState(setDefaultVariantAction, initialVariantState);
  const [delta, setDelta] = useState(koboToNairaInput(variant.priceDeltaKobo));

  const deltaLabel =
    variant.priceDeltaKobo === 0
      ? 'same price'
      : variant.priceDeltaKobo > 0
        ? `+${formatNaira(variant.priceDeltaKobo)}`
        : `-${formatNaira(Math.abs(variant.priceDeltaKobo))}`;

  return (
    <li
      style={{
        display: 'grid',
        gap: '0.5rem',
        padding: '0.5rem 0.625rem',
        border: '1px solid var(--color-border)',
        borderRadius: 8,
        background: '#ffffff',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          {variant.name}
          <span style={{ marginLeft: '0.5rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>{deltaLabel}</span>
          {variant.isDefault && (
            <span style={{ marginLeft: '0.5rem' }}>
              <Badge tone="neutral">Default</Badge>
            </span>
          )}
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', flexWrap: 'wrap' }}>
          {!variant.isDefault && (
            <form action={defaultAction}>
              <input type="hidden" name="variantId" value={variant.id} />
              <SmallButton>Make default</SmallButton>
            </form>
          )}
          <button
            type="button"
            onClick={() => setEditing((value) => !value)}
            style={secondaryButtonStyle}
          >
            {editing ? 'Cancel' : 'Edit'}
          </button>
          <form action={deleteAction}>
            <input type="hidden" name="variantId" value={variant.id} />
            <DangerButton disabled={deleting}>{deleting ? 'Removing…' : 'Remove'}</DangerButton>
          </form>
        </div>
      </div>

      {editing && (
        <form
          action={saveAction}
          style={{
            display: 'flex',
            gap: '0.5rem',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            padding: '0.5rem',
            border: '1px solid var(--color-border)',
            borderRadius: 6,
            background: 'var(--color-bg)',
          }}
        >
          <input type="hidden" name="variantId" value={variant.id} />
          <div style={{ flex: '1 1 8rem', display: 'grid', gap: '0.25rem' }}>
            <label htmlFor={`var-name-${variant.id}`} style={labelStyle}>Name</label>
            <input
              id={`var-name-${variant.id}`}
              name="name"
              defaultValue={variant.name}
              required
              aria-invalid={saveState.fieldErrors['name'] ? true : undefined}
              style={inputStyle(Boolean(saveState.fieldErrors['name']))}
            />
            {saveState.fieldErrors['name'] !== undefined && <p style={errorStyle}>{saveState.fieldErrors['name']}</p>}
          </div>
          <div style={{ flex: '1 1 8rem', display: 'grid', gap: '0.25rem' }}>
            <label htmlFor={`var-delta-${variant.id}`} style={labelStyle}>Price difference (₦)</label>
            <input
              id={`var-delta-${variant.id}`}
              name="priceDeltaNaira"
              inputMode="decimal"
              value={delta}
              onChange={(event) => setDelta(event.target.value)}
              aria-invalid={saveState.fieldErrors['priceDelta'] ? true : undefined}
              style={inputStyle(Boolean(saveState.fieldErrors['priceDelta']))}
            />
            {saveState.fieldErrors['priceDelta'] !== undefined ? (
              <p style={errorStyle}>{saveState.fieldErrors['priceDelta']}</p>
            ) : (
              <p style={hintStyle}>0 for the same as the base price; a minus sign makes it cheaper.</p>
            )}
          </div>
          <button type="submit" disabled={saving} style={{ ...primaryButtonStyle, marginTop: '1.25rem' }}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}

      {rowMessage(saveState, deleteState, defaultState) !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.75rem',
            color: rowIsError(saveState, deleteState, defaultState) ? 'var(--color-danger)' : 'var(--color-success)',
          }}
        >
          {rowMessage(saveState, deleteState, defaultState)}
        </p>
      )}
    </li>
  );
}

/**
 * Which of the row's three actions spoke last.
 *
 * The variant row owns three separate forms (save, remove, make default) and each has
 * its own action state. Only one of them can have been submitted, so showing the
 * first non-idle message is unambiguous - and it keeps the row from stacking three
 * result lines under one another.
 */
function rowMessage(
  save: VariantActionState,
  remove: VariantActionState,
  makeDefault: VariantActionState,
): string | null {
  return (
    save.message ??
    remove.message ??
    makeDefault.message ??
    null
  );
}

function rowIsError(
  save: VariantActionState,
  remove: VariantActionState,
  makeDefault: VariantActionState,
): boolean {
  if (save.message !== null) return save.status === 'error';
  if (remove.message !== null) return remove.status === 'error';
  return makeDefault.status === 'error';
}

function AddVariantForm({ itemId }: { itemId: string }) {
  const [state, action, pending] = useActionState(createVariantAction, initialVariantState);
  const [delta, setDelta] = useState('0');

  const named = state.fieldErrors['name'] !== undefined;
  const deltaError = state.fieldErrors['priceDelta'] !== undefined;

  return (
    <form
      action={action}
      style={{
        display: 'flex',
        gap: '0.5rem',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        padding: '0.625rem',
        border: '1px dashed var(--color-border-strong)',
        borderRadius: 8,
      }}
    >
      <input type="hidden" name="itemId" value={itemId} />

      <div style={{ flex: '1 1 9rem', display: 'grid', gap: '0.25rem' }}>
        <label htmlFor={`add-var-name-${itemId}`} style={labelStyle}>Add a variant</label>
        <input
          id={`add-var-name-${itemId}`}
          name="name"
          placeholder="Full"
          required
          aria-invalid={named ? true : undefined}
          style={inputStyle(named)}
        />
        {named && <p style={errorStyle}>{state.fieldErrors['name']}</p>}
      </div>

      <div style={{ flex: '1 1 8rem', display: 'grid', gap: '0.25rem' }}>
        <label htmlFor={`add-var-delta-${itemId}`} style={labelStyle}>Price difference (₦)</label>
        <input
          id={`add-var-delta-${itemId}`}
          name="priceDeltaNaira"
          inputMode="decimal"
          value={delta}
          onChange={(event) => setDelta(event.target.value)}
          aria-invalid={deltaError ? true : undefined}
          style={inputStyle(deltaError)}
        />
        {deltaError ? (
          <p style={errorStyle}>{state.fieldErrors['priceDelta']}</p>
        ) : (
          <p style={hintStyle}>0, or a difference such as 500 or -200.</p>
        )}
      </div>

      <button type="submit" disabled={pending} style={{ ...primaryButtonStyle, marginTop: '1.25rem' }}>
        {pending ? 'Adding…' : 'Add variant'}
      </button>

      {state.status === 'saved' && (
        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-success)', flexBasis: '100%' }} role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}

// ── Add-ons ───────────────────────────────────────────────────────────────

function AddOnsTab({
  item,
  groups,
  addOnPageLink,
  extrasPageLink,
}: {
  item: MenuItemView;
  groups: readonly ItemGroupView[];
  addOnPageLink: MenuPageLink | null;
  extrasPageLink: MenuPageLink | null;
}) {
  return (
    <div style={{ display: 'grid', gap: '0.75rem' }}>
      <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
        Add-on groups are reusable lists of extras - “Make it a feast”, “Choose a drink”.
        Attaching one makes its options appear under {item.name} on the customer menu.
      </p>

      {groups.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          This business has no add-on groups yet.
          {addOnPageLink !== null && (
            <>
              {' '}
              <Link href={addOnPageLink.href} style={linkStyle}>
                Create one on the {addOnPageLink.label} page
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.375rem' }}>
          {groups.map((group) => (
            <GroupToggleRow key={group.id} itemId={item.id} group={group} />
          ))}
        </ul>
      )}

      {addOnPageLink !== null && (
        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
          <Link href={addOnPageLink.href} style={linkStyle}>
            Build or rename add-on groups
          </Link>
          {extrasPageLink !== null && (
            <>
              {' · '}
              <Link href={extrasPageLink.href} style={linkStyle}>
                Turn an option on or off
              </Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function GroupToggleRow({ itemId, group }: { itemId: string; group: ItemGroupView }) {
  const [state, action, pending] = useActionState(toggleGroupOnItemAction, initialAddOnState);

  return (
    <li>
      <form action={action} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="groupId" value={group.id} />
        <input type="hidden" name="attach" value={group.attached ? 'false' : 'true'} />
        <span style={{ fontSize: '0.875rem' }}>
          <strong>{group.name}</strong>
          <span style={{ marginLeft: '0.5rem', color: 'var(--color-text-subtle)', fontSize: '0.8125rem' }}>
            {group.optionCount} {group.optionCount === 1 ? 'option' : 'options'}
          </span>
          {group.attached && (
            <span style={{ marginLeft: '0.5rem' }}>
              <Badge tone="neutral">Attached</Badge>
            </span>
          )}
        </span>
        <button type="submit" disabled={pending} style={group.attached ? secondaryButtonStyle : primaryButtonStyle}>
          {pending ? 'Saving…' : group.attached ? 'Detach' : 'Attach'}
        </button>
      </form>
      {state.message !== null && (
        <p
          style={{
            margin: '0.25rem 0 0',
            fontSize: '0.75rem',
            color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
          }}
          role="status"
        >
          {state.message}
        </p>
      )}
    </li>
  );
}

// ── Stock ─────────────────────────────────────────────────────────────────

function StockTab({ item }: { item: MenuItemView }) {
  const [trackState, trackAction, trackPending] = useActionState(setStockTrackingAction, initialMenuState);
  const [adjustState, adjustAction, adjustPending] = useActionState(adjustStockAction, initialMenuState);
  const [threshold, setThreshold] = useState(String(item.lowStockThreshold));

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <form action={trackAction} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <input type="hidden" name="itemId" value={item.id} />
        <input type="hidden" name="track" value={item.isStockTracked ? 'false' : 'true'} />

        {!item.isStockTracked && (
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor={`stock-threshold-${item.id}`} style={labelStyle}>Low-stock alert at (units)</label>
            <input
              id={`stock-threshold-${item.id}`}
              name="threshold"
              inputMode="numeric"
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              style={{ ...inputStyle(false), width: '8rem' }}
            />
            <p style={hintStyle}>0 turns the alert off.</p>
          </div>
        )}

        <button type="submit" disabled={trackPending} style={item.isStockTracked ? secondaryButtonStyle : primaryButtonStyle}>
          {trackPending ? 'Saving…' : item.isStockTracked ? 'Turn stock tracking off' : 'Turn stock tracking on'}
        </button>

        {trackState.message !== null && (
          <p
            role="status"
            style={{ margin: 0, fontSize: '0.8125rem', color: trackState.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}
          >
            {trackState.message}
          </p>
        )}
      </form>

      {item.isStockTracked ? (
        <>
          <p style={{ margin: 0, fontSize: '0.875rem' }}>
            <strong>{item.stockQty}</strong> in stock
            {item.lowStockThreshold > 0 && (
              <span style={{ color: 'var(--color-text-subtle)' }}> (alert at {item.lowStockThreshold})</span>
            )}
          </p>

          <form action={adjustAction} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <input type="hidden" name="itemId" value={item.id} />

            <div style={{ display: 'grid', gap: '0.25rem', width: '7rem' }}>
              <label htmlFor={`stock-delta-${item.id}`} style={labelStyle}>Change</label>
              <input
                id={`stock-delta-${item.id}`}
                name="delta"
                inputMode="numeric"
                placeholder="-2"
                required
                aria-invalid={adjustState.fieldErrors['delta'] ? true : undefined}
                style={inputStyle(Boolean(adjustState.fieldErrors['delta']))}
              />
              {adjustState.fieldErrors['delta'] !== undefined && <p style={errorStyle}>{adjustState.fieldErrors['delta']}</p>}
            </div>

            <div style={{ display: 'grid', gap: '0.25rem', width: '11rem' }}>
              <label htmlFor={`stock-reason-${item.id}`} style={labelStyle}>Reason</label>
              <select id={`stock-reason-${item.id}`} name="reason" defaultValue="delivery" style={inputStyle(Boolean(adjustState.fieldErrors['reason']))}>
                <option value="delivery">Delivery / restock</option>
                <option value="wastage">Wastage / spoilage</option>
                <option value="count_correction">Count correction</option>
              </select>
            </div>

            <div style={{ display: 'grid', gap: '0.25rem', flex: '1 1 12rem' }}>
              <label htmlFor={`stock-note-${item.id}`} style={labelStyle}>
                Note <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>(optional)</span>
              </label>
              <input id={`stock-note-${item.id}`} name="note" style={inputStyle(Boolean(adjustState.fieldErrors['note']))} />
            </div>

            <button type="submit" disabled={adjustPending} style={{ ...primaryButtonStyle, marginTop: '1.25rem' }}>
              {adjustPending ? 'Recording…' : 'Record'}
            </button>

            {adjustState.message !== null && (
              <p
                role="status"
                style={{ margin: 0, flexBasis: '100%', fontSize: '0.8125rem', color: adjustState.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}
              >
                {adjustState.message}
              </p>
            )}
          </form>
        </>
      ) : (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
          Stock is not tracked for this item, so it can be ordered and re-ordered endlessly.
        </p>
      )}
    </div>
  );
}

// ── Hide / archive / delete ───────────────────────────────────────────────

function DangerTab({ item }: { item: MenuItemView }) {
  const [deleteState, deleteAction, deleting] = useActionState(deleteItemAction, initialMenuState);
  const [archiveState, archiveAction, archiving] = useActionState(archiveItemAction, initialMenuState);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <section style={{ display: 'grid', gap: '0.375rem' }}>
        <h4 style={{ margin: 0, fontSize: '0.875rem' }}>Show or hide</h4>
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
          Hiding takes the item off the customer menu but keeps it here, one click from
          coming back.
        </p>
        <form action={toggleItemStatusAction} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <input type="hidden" name="itemId" value={item.id} />
          <SmallButton>{item.status === 'active' ? 'Hide from customers' : 'Show to customers'}</SmallButton>
          {item.status === 'hidden' && <Badge tone="warning">Hidden</Badge>}
        </form>
      </section>

      <section style={{ display: 'grid', gap: '0.375rem' }}>
        <h4 style={{ margin: 0, fontSize: '0.875rem' }}>Archive</h4>
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
          Archiving removes the item from the menu for good but keeps its record, its
          stock history and every past order that included it.
        </p>
        <form action={archiveAction} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="hidden" name="itemId" value={item.id} />
          <button type="submit" disabled={archiving} style={secondaryButtonStyle}>
            {archiving ? 'Archiving…' : 'Archive this item'}
          </button>
          {archiveState.message !== null && (
            <p
              role="status"
              style={{ margin: 0, fontSize: '0.8125rem', color: archiveState.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)' }}
            >
              {archiveState.message}
            </p>
          )}
        </form>
      </section>

      <section style={{ display: 'grid', gap: '0.375rem' }}>
        <h4 style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-danger)' }}>Delete</h4>
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
          Deleting removes the item, its variants and its add-on links permanently. Past
          orders keep their own copy of the name and price, so receipts are unaffected.
          An item with stock history cannot be deleted - archive it instead.
        </p>

        {!confirmOpen ? (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            style={{ ...secondaryButtonStyle, color: 'var(--color-danger)', borderColor: 'var(--color-danger-border)', justifySelf: 'start' }}
          >
            Delete this item…
          </button>
        ) : (
          <form
            action={deleteAction}
            style={{
              display: 'grid',
              gap: '0.5rem',
              padding: '0.75rem',
              border: '1px solid var(--color-danger-border)',
              borderRadius: 8,
              background: 'var(--color-danger-bg)',
              maxWidth: '26rem',
            }}
          >
            <input type="hidden" name="itemId" value={item.id} />
            <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
              Delete “{item.name}” permanently? This cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <DangerButton disabled={deleting}>{deleting ? 'Deleting…' : 'Yes, delete it'}</DangerButton>
              <button type="button" onClick={() => setConfirmOpen(false)} style={secondaryButtonStyle}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {deleteState.status === 'error' && (
          <p role="status" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
            {deleteState.message}
          </p>
        )}
      </section>
    </div>
  );
}
