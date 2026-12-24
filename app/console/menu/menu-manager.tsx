'use client';

/**
 * Menu manager (FR-010 – FR-014).
 *
 * Layout choice: categories are sections, items are rows inside them, and each
 * category has its own add-item form. That mirrors how a manager thinks about a menu
 * ("starters, mains, drinks") rather than presenting a flat list of every item, which
 * is unusable past about twenty.
 *
 * Every action is a server action with `<form>`, so all of this works without client
 * JavaScript. The only client-side code is the two forms that need `useActionState`
 * to show errors inline.
 */

import { useActionState, useEffect, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { koboToNairaInput } from '@/lib/naira';
import {
  createCategoryAction,
  createItemAction,
  moveCategoryAction,
  toggleCategoryStatusAction,
  toggleItemStatusAction,
  type MenuActionState,
} from './actions';
import { initialMenuState } from './state';

export interface MenuItemView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceKobo: number;
  readonly status: 'active' | 'hidden' | 'archived';
  readonly isStockTracked: boolean;
  readonly stockQty: number;
  readonly lowStockThreshold: number;
  readonly stationName: string | null;
}

export interface MenuCategoryView {
  readonly id: string;
  readonly name: string;
  readonly status: 'active' | 'hidden' | 'archived';
  /** Parent category id when this is a sub-category (Drinks > Alcoholic), else null. */
  readonly parentId?: string | null;
  readonly items: readonly MenuItemView[];
  /** Sub-categories, in menu order. Absent or empty means a leaf. */
  readonly children?: readonly MenuCategoryView[];
}

export interface MenuStation {
  readonly id: string;
  readonly name: string;
}

export function MenuManager({
  categories,
  stations,
  canEdit,
}: {
  categories: readonly MenuCategoryView[];
  stations: readonly MenuStation[];
  canEdit: boolean;
}) {
  const [showNewCategory, setShowNewCategory] = useState(categories.length === 0);

  const countItems = (list: readonly MenuCategoryView[]): number =>
    list.reduce(
      (sum, category) =>
        sum + category.items.length + countItems(category.children ?? []),
      0,
    );
  const countCategories = (list: readonly MenuCategoryView[]): number =>
    list.reduce((sum, category) => sum + 1 + countCategories(category.children ?? []), 0);

  const itemCount = countItems(categories);
  const categoryCount = countCategories(categories);

  /*
   * Only top-level categories can be a parent, because the database allows one level
   * only. Offering a sub-category in this list would invite a save the trigger refuses.
   */
  const parentOptions = categories.map((category) => ({ id: category.id, name: category.name }));

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      <section>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '1rem',
            marginBottom: '0.75rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.125rem' }}>
            Categories and items
            <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: 400, color: 'var(--color-text-subtle)' }}>
              {categoryCount} categories · {itemCount} items
            </span>
          </h2>
          {canEdit && !showNewCategory && (
            <button
              type="button"
              onClick={() => setShowNewCategory(true)}
              style={secondaryButtonStyle}
            >
              Add category
            </button>
          )}
        </div>

        {showNewCategory && canEdit && (
          <NewCategoryForm
            parents={parentOptions}
            onDone={() => setShowNewCategory(false)}
          />
        )}

        {categories.length === 0 && !showNewCategory && (
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            No categories yet. Add one to start building the menu — for example
            “Starters”, “Mains” or “Drinks”.
          </p>
        )}

        <div style={{ display: 'grid', gap: '1rem', marginTop: '1rem' }}>
          {categories.map((category, index) => (
            <div key={category.id} style={{ display: 'grid', gap: '0.75rem' }}>
              <CategorySection
                category={category}
                stations={stations}
                canEdit={canEdit}
                isFirst={index === 0}
                isLast={index === categories.length - 1}
              />

              {/* Sub-categories, indented under their parent so the hierarchy reads. */}
              {(category.children ?? []).length > 0 && (
                <div
                  style={{
                    display: 'grid',
                    gap: '0.75rem',
                    marginLeft: '1.25rem',
                    paddingLeft: '0.75rem',
                    borderLeft: '2px solid var(--color-border)',
                  }}
                >
                  {(category.children ?? []).map((child) => (
                    <CategorySection
                      key={child.id}
                      category={child}
                      stations={stations}
                      canEdit={canEdit}
                      isFirst
                      isLast
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function CategorySection({
  category,
  stations,
  canEdit,
  isFirst,
  isLast,
}: {
  category: MenuCategoryView;
  stations: readonly MenuStation[];
  canEdit: boolean;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [adding, setAdding] = useState(false);

  return (
    <section
      style={{
        border: '1px solid var(--color-border)',
        borderRadius: 10,
        background: '#ffffff',
        overflow: 'hidden',
        // A hidden category is visually muted, so "why is this not on the menu" has
        // an answer on screen rather than requiring a click.
        opacity: category.status === 'active' ? 1 : 0.65,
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
          borderBottom: '1px solid var(--color-border)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>{category.name}</h3>
          {category.status === 'hidden' && <Badge tone="warning">Hidden — not on the menu</Badge>}
          <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
            {category.items.length} {category.items.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        {canEdit && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            {/* Order controls. Plain forms so they work without JavaScript and
                cannot fire on a stray page load. */}
            <form action={moveCategoryAction} style={{ display: 'inline' }}>
              <input type="hidden" name="categoryId" value={category.id} />
              <input type="hidden" name="direction" value="up" />
              <IconButton label={`Move ${category.name} up`} disabled={isFirst}>
                ↑
              </IconButton>
            </form>
            <form action={moveCategoryAction} style={{ display: 'inline' }}>
              <input type="hidden" name="categoryId" value={category.id} />
              <input type="hidden" name="direction" value="down" />
              <IconButton label={`Move ${category.name} down`} disabled={isLast}>
                ↓
              </IconButton>
            </form>
            <form action={toggleCategoryStatusAction} style={{ display: 'inline' }}>
              <input type="hidden" name="categoryId" value={category.id} />
              <SmallButton>
                {category.status === 'active' ? 'Hide' : 'Show'}
              </SmallButton>
            </form>
            <button type="button" onClick={() => setAdding((value) => !value)} style={secondaryButtonStyle}>
              {adding ? 'Cancel' : 'Add item'}
            </button>
          </div>
        )}
      </header>

      {category.items.length === 0 ? (
        <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
          No items in this category yet.
        </p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {category.items.map((item) => (
            <ItemRow key={item.id} item={item} canEdit={canEdit} />
          ))}
        </ul>
      )}

      {adding && canEdit && (
        <div style={{ borderTop: '1px solid var(--color-border)', padding: '1rem' }}>
          <NewItemForm
            categoryId={category.id}
            stations={stations}
            onDone={() => setAdding(false)}
          />
        </div>
      )}
    </section>
  );
}

function ItemRow({ item, canEdit }: { item: MenuItemView; canEdit: boolean }) {
  const soldOut = item.isStockTracked && item.stockQty <= 0;
  const lowStock =
    item.isStockTracked && item.lowStockThreshold > 0 && item.stockQty <= item.lowStockThreshold;

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.75rem 1rem',
        borderTop: '1px solid var(--color-border)',
        opacity: item.status === 'active' ? 1 : 0.6,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9375rem' }}>
          {item.name}
          {item.status === 'hidden' && (
            <span style={{ marginLeft: '0.5rem' }}>
              <Badge tone="warning">Hidden</Badge>
            </span>
          )}
          {soldOut && (
            <span style={{ marginLeft: '0.5rem' }}>
              <Badge tone="danger">Sold out</Badge>
            </span>
          )}
          {!soldOut && lowStock && (
            <span style={{ marginLeft: '0.5rem' }}>
              <Badge tone="warning">
                Low stock: {item.stockQty} left
              </Badge>
            </span>
          )}
        </p>
        {item.description !== '' && (
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-subtle)' }}>
            {item.description}
          </p>
        )}
        {item.stationName !== null && (
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            {item.stationName}
            {item.isStockTracked && ` · ${item.stockQty} in stock`}
          </p>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
        <span style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
          {formatNaira(item.priceKobo)}
        </span>
        {canEdit && (
          <form action={toggleItemStatusAction}>
            <input type="hidden" name="itemId" value={item.id} />
            <SmallButton>{item.status === 'active' ? 'Hide' : 'Show'}</SmallButton>
          </form>
        )}
      </div>
    </li>
  );
}

function NewCategoryForm({
  onDone,
  parents,
}: {
  onDone: () => void;
  /** Top-level categories that could be the parent of the new category. */
  parents: readonly { readonly id: string; readonly name: string }[];
}) {
  const [state, action, pending] = useActionState(createCategoryAction, initialMenuState);

  // Collapse the form after a successful save. In an effect, not during render:
  // calling a parent setState mid-render is a React error and an infinite loop risk.
  useEffect(() => {
    if (state.status === 'saved') onDone();
  }, [state.status, onDone]);

  return (
    <form
      action={action}
      style={{
        display: 'flex',
        gap: '0.5rem',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        padding: '0.75rem',
        background: 'var(--color-bg)',
        border: '1px solid var(--color-border)',
        borderRadius: 8,
      }}
    >
      <div style={{ flex: '1 1 14rem', display: 'grid', gap: '0.25rem' }}>
        <label htmlFor="new-category-name" style={labelStyle}>
          Category name
        </label>
        <input
          id="new-category-name"
          name="name"
          required
          placeholder="Starters"
          aria-describedby={state.fieldErrors['name'] ? 'new-category-error' : undefined}
          aria-invalid={state.fieldErrors['name'] ? true : undefined}
          style={inputStyle(Boolean(state.fieldErrors['name']))}
        />
        {state.fieldErrors['name'] !== undefined && (
          <p id="new-category-error" style={errorStyle}>
            {state.fieldErrors['name']}
          </p>
        )}
      </div>

      {/*
        Parent category. Empty means top level. Only top-level categories are offered,
        because the database allows one level of nesting and a sub-category listed here
        would produce a save the trigger refuses.
      */}
      {parents.length > 0 && (
        <div style={{ flex: '1 1 12rem', display: 'grid', gap: '0.25rem' }}>
          <label htmlFor="new-category-parent" style={labelStyle}>
            Parent category <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>(optional)</span>
          </label>
          <select
            id="new-category-parent"
            name="parentId"
            defaultValue=""
            style={inputStyle(Boolean(state.fieldErrors['parentId']))}
          >
            <option value="">None - top-level category</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.name}
              </option>
            ))}
          </select>
          {state.fieldErrors['parentId'] !== undefined && (
            <p style={errorStyle}>{state.fieldErrors['parentId']}</p>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', paddingTop: '1.25rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Adding…' : 'Add'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function NewItemForm({
  categoryId,
  stations,
  onDone,
}: {
  categoryId: string;
  stations: readonly MenuStation[];
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(createItemAction, initialMenuState);
  const [price, setPrice] = useState('');
  const preview = parsePreview(price);

  useEffect(() => {
    if (state.status === 'saved') onDone();
  }, [state.status, onDone]);

  const hasErrors = Object.keys(state.fieldErrors).length > 0;

  return (
    <form action={action} style={{ display: 'grid', gap: '0.75rem' }}>
      <input type="hidden" name="categoryId" value={categoryId} />

      {hasErrors && (
        <div
          role="alert"
          style={{
            padding: '0.625rem 0.75rem',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 6,
            color: 'var(--color-danger)',
            fontSize: '0.8125rem',
          }}
        >
          {state.message}
        </div>
      )}

      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))' }}>
        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`item-name-${categoryId}`} style={labelStyle}>
            Item name
          </label>
          <input
            id={`item-name-${categoryId}`}
            name="name"
            required
            placeholder="Jollof rice"
            aria-invalid={state.fieldErrors['name'] ? true : undefined}
            style={inputStyle(Boolean(state.fieldErrors['name']))}
          />
          {state.fieldErrors['name'] !== undefined && (
            <p style={errorStyle}>{state.fieldErrors['name']}</p>
          )}
        </div>

        <div style={{ display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`item-price-${categoryId}`} style={labelStyle}>
            Price (₦)
          </label>
          <input
            id={`item-price-${categoryId}`}
            name="priceNaira"
            required
            inputMode="decimal"
            placeholder="2500"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            aria-describedby={`item-price-hint-${categoryId}`}
            aria-invalid={state.fieldErrors['priceNaira'] ? true : undefined}
            style={inputStyle(Boolean(state.fieldErrors['priceNaira']))}
          />
          {state.fieldErrors['priceNaira'] !== undefined ? (
            <p style={errorStyle}>{state.fieldErrors['priceNaira']}</p>
          ) : (
            <p id={`item-price-hint-${categoryId}`} style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
              {preview === null ? 'Enter naira, e.g. 2500 or 2500.50' : `Customers see ${preview}`}
            </p>
          )}
        </div>

        {stations.length > 0 && (
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label htmlFor={`item-station-${categoryId}`} style={labelStyle}>
              Station
            </label>
            <select
              id={`item-station-${categoryId}`}
              name="stationId"
              defaultValue=""
              style={inputStyle(false)}
            >
              <option value="">Category default</option>
              {stations.map((station) => (
                <option key={station.id} value={station.id}>
                  {station.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <label htmlFor={`item-desc-${categoryId}`} style={labelStyle}>
          Description <span style={{ fontWeight: 400, color: 'var(--color-text-subtle)' }}>(optional)</span>
        </label>
        <input
          id={`item-desc-${categoryId}`}
          name="description"
          placeholder="Served with fried plantain"
          style={inputStyle(Boolean(state.fieldErrors['description']))}
        />
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Adding…' : 'Add item'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Client-side echo of the server's parser, for the price hint only. */
function parsePreview(input: string): string | null {
  const cleaned = input.replace(/₦/g, '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  const kobo = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(kobo)) return null;
  return formatNaira(kobo);
}

export function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: 'warning' | 'danger' | 'neutral';
}) {
  const palette = {
    warning: { background: 'var(--color-warning-bg)', border: 'var(--color-warning-border)', color: 'var(--color-warning)' },
    danger: { background: 'var(--color-danger-bg)', border: 'var(--color-danger-border)', color: 'var(--color-danger)' },
    neutral: { background: 'var(--color-border)', border: 'var(--color-border)', color: '#334155' },
  }[tone];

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
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

function SmallButton({ children }: { children: React.ReactNode }) {
  return <button type="submit" style={smallButtonStyle}>{children}</button>;
}

function IconButton({
  children,
  label,
  disabled,
}: {
  children: React.ReactNode;
  label: string;
  disabled: boolean;
}) {
  return (
    <button
      type="submit"
      aria-label={label}
      disabled={disabled}
      style={{
        ...smallButtonStyle,
        padding: '0.125rem 0.375rem',
        opacity: disabled ? 0.35 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  );
}

const labelStyle: React.CSSProperties = { fontSize: '0.8125rem', fontWeight: 600 };
const errorStyle: React.CSSProperties = { margin: 0, fontSize: '0.75rem', color: '#dc2626' };

const primaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: 'var(--color-accent)',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
  alignSelf: 'flex-start',
};

const secondaryButtonStyle: React.CSSProperties = {
  padding: '0.5rem 0.875rem',
  background: '#ffffff',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 6,
  fontSize: '0.875rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const smallButtonStyle: React.CSSProperties = {
  padding: '0.25rem 0.5rem',
  background: '#ffffff',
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
    background: '#ffffff',
  };
}
