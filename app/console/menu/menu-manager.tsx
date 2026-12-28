'use client';

/**
 * Menu manager (FR-010 – FR-014).
 *
 * ## Layout
 *
 * Categories are sections, items are rows inside them, and each category has its own
 * add-item form. That mirrors how a manager thinks about a menu ("starters, mains,
 * drinks") rather than presenting a flat list of every item, which is unusable past
 * about twenty.
 *
 * ## Click a row to manage the whole item (client feedback, 2026-12-27)
 *
 * Clicking an item opens the item panel in place (see `item-panel.tsx`): edit, variants,
 * add-ons, stock, hide, archive, delete. Before this the item's edit action existed in
 * `actions.ts` but no screen called it, and variants lived on a separate page the owner
 * had to find after adding a dish.
 *
 * ## Why each row's name is a real button
 *
 * A row that opens on click must be reachable by keyboard and announced by a screen
 * reader as something that does something. So the name is a `<button>` with
 * `aria-expanded`, and the Hide/Show control stays a plain form of its own so the two
 * never nest.
 */

import { useActionState, useEffect, useState } from 'react';
import { formatNaira } from '@/lib/money';
import {
  archiveCategoryAction,
  createCategoryAction,
  createItemAction,
  deleteCategoryAction,
  deleteItemsAction,
  moveCategoryAction,
  toggleCategoryStatusAction,
  toggleItemStatusAction,
  updateCategoryAction,
  type MenuActionState,
} from './actions';
import { initialMenuState } from './state';
import { ItemPanel, type ItemGroupView } from './item-panel';
import {
  Badge,
  DangerButton,
  IconButton,
  SmallButton,
  errorStyle,
  hintStyle,
  inputStyle,
  labelStyle,
  parsePreview,
  primaryButtonStyle,
  secondaryButtonStyle,
  smallButtonStyle,
} from './ui';
import type { MenuCategoryView, MenuItemView, MenuStation } from './menu-types';

export type { MenuCategoryView, MenuItemView, MenuStation } from './menu-types';

/** A category as an option in the "move this item to" select. */
export interface CategoryOption {
  readonly id: string;
  readonly name: string;
  /** The parent's name when this is a sub-category, so the select can indent it. */
  readonly parentName: string | null;
}

/** An add-on group in the business, before being resolved per item. */
export interface AddOnGroupSummary {
  readonly id: string;
  readonly name: string;
  readonly optionCount: number;
}

/** A permission-filtered link to another console page, resolved on the server. */
export interface MenuPageLink {
  readonly href: string;
  readonly label: string;
}

export function MenuManager({
  categories,
  stations,
  categoryOptions,
  addOnGroups,
  attachedGroupIdsByItem,
  addOnPageLink,
  extrasPageLink,
  canEdit,
  canEditCategories,
  canAdjustStock,
}: {
  categories: readonly MenuCategoryView[];
  stations: readonly MenuStation[];
  /** Every non-archived category, flat, for the item panel's category select. */
  categoryOptions: readonly CategoryOption[];
  /** Every add-on group in the business, with its option count. */
  addOnGroups: readonly AddOnGroupSummary[];
  /** item id -> the add-on group ids attached to it. */
  attachedGroupIdsByItem: Readonly<Record<string, readonly string[]>>;
  /** Link to the page where add-on groups are built, if this member may open it. */
  addOnPageLink: MenuPageLink | null;
  /** Link to the page where an option is switched on or off, if allowed. */
  extrasPageLink: MenuPageLink | null;
  canEdit: boolean;
  /**
   * Whole-menu editing: create/rename/delete categories, reorder and hide them.
   * False for a station-scoped editor (`menu.edit.station`), who edits dishes only.
   */
  canEditCategories: boolean;
  /** `stock.adjust`: shows the Stock tab in the item panel. */
  canAdjustStock: boolean;
}) {
  const [showNewCategory, setShowNewCategory] = useState(categories.length === 0);

  /*
   * Bulk selection (client request 2026-12-28). Deleting a category is refused while it
   * still holds dishes, so emptying one used to mean deleting its dishes one at a time.
   * Tick several and delete them together instead.
   *
   * The selected ids live here so the action bar and every row agree, and the bar's
   * count is simply `selected.size`.
   */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const toggleSelect = (itemId: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const setCategorySelected = (itemIds: readonly string[], on: boolean) => {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of itemIds) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelected(new Set());

  /*
   * Self-healing selection. After a bulk delete the page re-renders without the deleted
   * rows, but their ids are still in `selected`. Left alone the bar would go on counting
   * dishes that no longer exist (and offer to delete them again). Deriving what is
   * actually on screen each render means a vanished id simply drops out: no effect, no
   * extra refresh, and the bar disappears once the last selected dish is gone.
   */
  const liveItemIds = new Set<string>();
  const collectItemIds = (list: readonly MenuCategoryView[]) => {
    for (const category of list) {
      for (const item of category.items) liveItemIds.add(item.id);
      collectItemIds(category.children ?? []);
    }
  };
  collectItemIds(categories);
  const liveSelected = new Set([...selected].filter((id) => liveItemIds.has(id)));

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

  /** Resolve the business-wide add-on groups into per-item attached/not states. */
  const groupsForItem = (itemId: string): readonly ItemGroupView[] => {
    const attached = new Set(attachedGroupIdsByItem[itemId] ?? []);
    return addOnGroups.map((group) => ({
      id: group.id,
      name: group.name,
      optionCount: group.optionCount,
      attached: attached.has(group.id),
    }));
  };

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
          {canEditCategories && !showNewCategory && (
            <button
              type="button"
              onClick={() => setShowNewCategory(true)}
              style={secondaryButtonStyle}
            >
              Add category
            </button>
          )}
        </div>

        {showNewCategory && canEditCategories && (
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
                categoryOptions={categoryOptions}
                parentOptions={parentOptions}
                groupsForItem={groupsForItem}
                addOnPageLink={addOnPageLink}
                extrasPageLink={extrasPageLink}
                canEdit={canEdit}
                canEditCategories={canEditCategories}
                canAdjustStock={canAdjustStock}
                isFirst={index === 0}
                isLast={index === categories.length - 1}
                isTopLevel
                selected={liveSelected}
                onToggleSelect={toggleSelect}
                onSelectCategory={setCategorySelected}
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
                      categoryOptions={categoryOptions}
                      parentOptions={parentOptions}
                      groupsForItem={groupsForItem}
                      addOnPageLink={addOnPageLink}
                      extrasPageLink={extrasPageLink}
                      canEdit={canEdit}
                      canEditCategories={canEditCategories}
                      canAdjustStock={canAdjustStock}
                      isFirst
                      isLast
                      selected={liveSelected}
                      onToggleSelect={toggleSelect}
                      onSelectCategory={setCategorySelected}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/*
        Always mounted while editing, so the result line ("Deleted 2 items.") is still
        shown after the last selected dish disappears and the bar has no controls left.
        It renders nothing when there is neither a selection nor a result to report.
      */}
      {canEdit && (
        <BulkActionBar
          selected={liveSelected}
          onClear={clearSelection}
        />
      )}
    </div>
  );
}

function CategorySection({
  category,
  stations,
  categoryOptions,
  parentOptions,
  groupsForItem,
  addOnPageLink,
  extrasPageLink,
  canEdit,
  canEditCategories,
  canAdjustStock,
  isFirst,
  isLast,
  isTopLevel = false,
  selected,
  onToggleSelect,
  onSelectCategory,
}: {
  category: MenuCategoryView;
  stations: readonly MenuStation[];
  categoryOptions: readonly CategoryOption[];
  parentOptions: readonly { readonly id: string; readonly name: string }[];
  groupsForItem: (itemId: string) => readonly ItemGroupView[];
  addOnPageLink: MenuPageLink | null;
  extrasPageLink: MenuPageLink | null;
  canEdit: boolean;
  /** Whole-menu editing: create/rename/delete/reorder/hide categories. */
  canEditCategories: boolean;
  canAdjustStock: boolean;
  isFirst: boolean;
  isLast: boolean;
  /** Only a top-level category can be reordered among its siblings. */
  isTopLevel?: boolean;
  /** Ids of items currently ticked for bulk delete. */
  selected: ReadonlySet<string>;
  onToggleSelect: (itemId: string) => void;
  onSelectCategory: (itemIds: readonly string[], on: boolean) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);

  const childCount = (category.children ?? []).length;
  const itemIds = category.items.map((item) => item.id);
  const allSelected = itemIds.length > 0 && itemIds.every((id) => selected.has(id));
  const someSelected = itemIds.some((id) => selected.has(id)) && !allSelected;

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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', flexWrap: 'wrap' }}>
            {/* Order controls. Plain forms so they work without JavaScript and
                cannot fire on a stray page load. Reordering applies to top-level
                siblings only: a sub-category's position is its parent's list.
                A station-scoped menu editor sees these controls disabled — a
                category is the shape of the menu, not one station's dish. */}
            {isTopLevel && (
              <>
                <form action={moveCategoryAction} style={{ display: 'inline' }}>
                  <input type="hidden" name="categoryId" value={category.id} />
                  <input type="hidden" name="direction" value="up" />
                  <IconButton label={`Move ${category.name} up`} disabled={isFirst || !canEditCategories}>
                    ↑
                  </IconButton>
                </form>
                <form action={moveCategoryAction} style={{ display: 'inline' }}>
                  <input type="hidden" name="categoryId" value={category.id} />
                  <input type="hidden" name="direction" value="down" />
                  <IconButton label={`Move ${category.name} down`} disabled={isLast || !canEditCategories}>
                    ↓
                  </IconButton>
                </form>
              </>
            )}
            {canEditCategories && (
              <>
                <button type="button" onClick={() => setEditing((value) => !value)} style={secondaryButtonStyle}>
                  {editing ? 'Cancel' : 'Edit'}
                </button>
                <form action={toggleCategoryStatusAction} style={{ display: 'inline' }}>
                  <input type="hidden" name="categoryId" value={category.id} />
                  <SmallButton>
                    {category.status === 'active' ? 'Hide' : 'Show'}
                  </SmallButton>
                </form>
              </>
            )}
            <button type="button" onClick={() => setAdding((value) => !value)} style={secondaryButtonStyle}>
              {adding ? 'Cancel' : 'Add item'}
            </button>
          </div>
        )}
      </header>

      {editing && canEditCategories && (
        <div style={{ borderBottom: '1px solid var(--color-border)', padding: '0.75rem 1rem', background: 'var(--color-bg)' }}>
          <CategoryEditForm
            category={category}
            parents={parentOptions.filter((parent) => parent.id !== category.id)}
            hasChildren={childCount > 0}
            onDone={() => setEditing(false)}
          />
        </div>
      )}

      {category.items.length === 0 ? (
        <p style={{ margin: 0, padding: '1rem', fontSize: '0.875rem', color: 'var(--color-text-subtle)' }}>
          No items in this category yet.
        </p>
      ) : (
        <>
          {canEdit && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', borderTop: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              {/*
                Select-all for this category. Indeterminate when only some of its dishes
                are ticked, which is the standard tri-state a checkbox with children has.
              */}
              <input
                type="checkbox"
                aria-label={`Select all items in ${category.name}`}
                aria-checked={allSelected ? 'true' : someSelected ? 'mixed' : 'false'}
                ref={(element) => {
                  if (element) element.indeterminate = someSelected;
                }}
                checked={allSelected}
                onChange={(event) => onSelectCategory(itemIds, event.target.checked)}
              />
              <span>Select all {category.items.length} in this category</span>
            </div>
          )}
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {category.items.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                stations={stations}
                categoryOptions={categoryOptions}
                addOnGroups={groupsForItem(item.id)}
                addOnPageLink={addOnPageLink}
                extrasPageLink={extrasPageLink}
                canEdit={canEdit}
                canAdjustStock={canAdjustStock}
                selected={selected.has(item.id)}
                onToggleSelect={onToggleSelect}
              />
            ))}
          </ul>
        </>
      )}

      {adding && canEdit && (
        <div style={{ borderTop: '1px solid var(--color-border)', padding: '1rem' }}>
          <NewItemForm
            categoryId={category.id}
            stations={stations}
            stationScoped={!canEditCategories}
            onDone={() => setAdding(false)}
          />
        </div>
      )}

      {canEditCategories && <CategoryDangerZone category={category} childCount={childCount} />}
    </section>
  );
}

/**
 * Archive and delete, kept at the foot of the section rather than in the header.
 *
 * The header is where the day-to-day work is (add, edit, reorder). Putting an
 * irreversible control up there beside "Add item" is how a section gets lost by
 * accident while adding a dish to it.
 */
/**
 * The sticky bar with bulk actions for the ticked items (client request 2026-12-28).
 *
 * ## Why a sticky bar at the bottom and not a per-row button
 *
 * The complaint was that emptying a category meant deleting its dishes one at a time.
 * The fix is to tick several and act once — and the action has to be reachable no matter
 * how long the menu is, so the bar sticks to the bottom of the viewport while anything
 * is selected. It is not rendered at all when nothing is ticked, so it never covers
 * content for no reason.
 *
 * ## Why it asks for a confirm step
 *
 * `deleteItemsAction` removes rows permanently (there is no undo; an item with stock
 * history is skipped instead). So the first click opens an inline confirmation naming
 * the count, and the second submits. The destructive button is disabled while the form
 * is in flight, and the result line stays until the bar is closed.
 */
function BulkActionBar({
  selected,
  onClear,
}: {
  selected: ReadonlySet<string>;
  onClear: () => void;
}) {
  const [state, action, pending] = useActionState(deleteItemsAction, initialMenuState);
  const [confirming, setConfirming] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  /*
   * A new action result resets the local view: back to the plain controls (not the
   * confirmation) and, if the owner dismissed the previous message, showing again.
   * Derived during render rather than in an effect - the standard React pattern, and it
   * avoids painting one frame of the previous state first.
   */
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    setConfirming(false);
    setDismissed(false);
  }

  const count = selected.size;
  const message = dismissed ? null : state.message;

  /*
   * The bar is mounted for the whole of a menu edit (so a result line can outlive the
   * selection), but it paints nothing until there is something to say: no ticked dishes
   * and no message means no controls and no status text.
   */
  if (count === 0 && message === null) return null;

  return (
    <div
      role="region"
      aria-label="Bulk actions for selected items"
      style={{
        position: 'sticky',
        bottom: '0.75rem',
        zIndex: 30,
        display: 'grid',
        gap: '0.5rem',
        padding: '0.75rem 1rem',
        border: '1px solid var(--color-border-strong)',
        borderRadius: 10,
        background: 'var(--color-surface)',
        boxShadow: '0 4px 16px rgba(30, 22, 12, 0.12)',
      }}
    >
      {/* Only offer the controls while there is a live selection to act on. */}
      {count > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>
            {count} {count === 1 ? 'item' : 'items'} selected
          </span>

          {!confirming ? (
            <>
              <button
                type="button"
                onClick={() => setConfirming(true)}
                style={{
                  padding: '0.375rem 0.75rem',
                  background: 'var(--color-danger-bg)',
                  color: 'var(--color-danger)',
                  border: '1px solid var(--color-danger-border)',
                  borderRadius: 6,
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Delete selected…
              </button>
              <button type="button" onClick={onClear} style={secondaryButtonStyle}>
                Clear selection
              </button>
            </>
          ) : (
            <form action={action} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {[...selected].map((id) => (
                <input key={id} type="hidden" name="itemIds" value={id} />
              ))}
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
                Delete {count} {count === 1 ? 'item' : 'items'} permanently? This cannot be undone.
              </span>
              <DangerButton disabled={pending}>{pending ? 'Deleting…' : 'Yes, delete'}</DangerButton>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                style={secondaryButtonStyle}
              >
                Cancel
              </button>
            </form>
          )}
        </div>
      )}

      {message !== null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <p
            role="status"
            style={{
              margin: 0,
              fontSize: '0.8125rem',
              color: state.status === 'error' ? 'var(--color-danger)' : 'var(--color-success)',
            }}
          >
            {message}
          </p>
          {count === 0 && (
            <button type="button" onClick={() => setDismissed(true)} style={secondaryButtonStyle}>
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CategoryDangerZone({
  category,
  childCount,
}: {
  category: MenuCategoryView;
  childCount: number;
}) {
  const [archiveState, archiveAction, archiving] = useActionState(archiveCategoryAction, initialMenuState);
  const [deleteState, deleteAction, deleting] = useActionState(deleteCategoryAction, initialMenuState);
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const busy = deleting || archiving;

  return (
    <div style={{ borderTop: '1px solid var(--color-border)', padding: '0.5rem 1rem', background: 'var(--color-bg)' }}>
      {!open ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setOpen(true)}
            style={{ ...smallButtonStyle, color: 'var(--color-text-subtle)' }}
          >
            Archive or delete this category
          </button>
          {archiveState.message !== null && (
            <p role="status" style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-success)' }}>
              {archiveState.message}
            </p>
          )}
          {deleteState.status === 'error' && (
            <p role="status" style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-danger)' }}>
              {deleteState.message}
            </p>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            <strong>Archive</strong> takes “{category.name}” off the menu and out of this
            editor, but keeps the record. <strong>Delete</strong> removes it for good, and
            is only allowed when the category has no items in it.
          </p>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <form action={archiveAction}>
              <input type="hidden" name="categoryId" value={category.id} />
              <button type="submit" disabled={busy} style={secondaryButtonStyle}>
                {archiving ? 'Archiving…' : 'Archive it'}
              </button>
            </form>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                style={{ ...secondaryButtonStyle, color: 'var(--color-danger)', borderColor: 'var(--color-danger-border)' }}
              >
                Delete…
              </button>
            ) : (
              <form action={deleteAction} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="hidden" name="categoryId" value={category.id} />
                <span style={{ fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
                  Delete “{category.name}” permanently?
                  {childCount > 0 ? ' Its sub-categories will move to the top level.' : ''}
                </span>
                <DangerButton disabled={busy}>{deleting ? 'Deleting…' : 'Yes, delete it'}</DangerButton>
                <button type="button" onClick={() => setConfirmDelete(false)} style={secondaryButtonStyle}>
                  Cancel
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => { setOpen(false); setConfirmDelete(false); }}
              style={{ ...smallButtonStyle, color: 'var(--color-text-subtle)', marginLeft: 'auto' }}
            >
              Close
            </button>
          </div>

          {deleteState.status === 'error' && (
            <p role="status" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
              {deleteState.message}
            </p>
          )}
          {archiveState.status === 'error' && (
            <p role="status" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
              {archiveState.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ItemRow({
  item,
  stations,
  categoryOptions,
  addOnGroups,
  addOnPageLink,
  extrasPageLink,
  canEdit,
  canAdjustStock,
  selected,
  onToggleSelect,
}: {
  item: MenuItemView;
  stations: readonly MenuStation[];
  categoryOptions: readonly CategoryOption[];
  addOnGroups: readonly ItemGroupView[];
  addOnPageLink: MenuPageLink | null;
  extrasPageLink: MenuPageLink | null;
  canEdit: boolean;
  canAdjustStock: boolean;
  /** Tick state for bulk selection. */
  selected: boolean;
  onToggleSelect: (itemId: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const soldOut = item.isStockTracked && item.stockQty <= 0;
  const lowStock =
    item.isStockTracked && item.lowStockThreshold > 0 && item.stockQty <= item.lowStockThreshold;

  return (
    <li
      style={{
        borderTop: '1px solid var(--color-border)',
        opacity: item.status === 'active' ? 1 : 0.6,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '1rem',
          padding: '0.75rem 1rem',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9375rem' }}>
            {canEdit && (
              <input
                type="checkbox"
                aria-label={`Select ${item.name} for bulk actions`}
                checked={selected}
                onChange={() => onToggleSelect(item.id)}
                style={{ marginRight: '0.5rem', verticalAlign: 'middle' }}
              />
            )}
            {canEdit ? (
              <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  font: 'inherit',
                  fontWeight: 600,
                  color: 'var(--color-text)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {item.name}
                <span aria-hidden="true" style={{ marginLeft: '0.375rem', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                  {open ? '▾' : '▸'}
                </span>
              </button>
            ) : (
              item.name
            )}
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
            {item.variants.length > 0 && (
              <span style={{ marginLeft: '0.5rem' }}>
                <Badge tone="neutral">
                  {item.variants.length} variant{item.variants.length === 1 ? '' : 's'}
                </Badge>
              </span>
            )}
            {addOnGroups.some((group) => group.attached) && (
              <span style={{ marginLeft: '0.5rem' }}>
                <Badge tone="neutral">Add-ons</Badge>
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
          {canEdit && !open && (
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
              Click the name to edit it, add variants or add-ons, or track its stock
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
      </div>

      {open && canEdit && (
        <ItemPanel
          item={item}
          categories={categoryOptions}
          stations={stations}
          canAdjustStock={canAdjustStock}
          variants={item.variants}
          addOnGroups={addOnGroups}
          addOnPageLink={addOnPageLink}
          extrasPageLink={extrasPageLink}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

function CategoryEditForm({
  category,
  parents,
  hasChildren,
  onDone,
}: {
  category: MenuCategoryView;
  parents: readonly { readonly id: string; readonly name: string }[];
  hasChildren: boolean;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(updateCategoryAction, initialMenuState);

  useEffect(() => {
    if (state.status === 'saved') onDone();
  }, [state.status, onDone]);

  return (
    <form action={action} style={{ display: 'grid', gap: '0.5rem' }}>
      <input type="hidden" name="categoryId" value={category.id} />

      {Object.keys(state.fieldErrors).length > 0 && state.message !== null && (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '0.5rem 0.625rem',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 6,
            color: 'var(--color-danger)',
            fontSize: '0.8125rem',
          }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 12rem', display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`cat-name-${category.id}`} style={labelStyle}>Category name</label>
          <input
            id={`cat-name-${category.id}`}
            name="name"
            defaultValue={category.name}
            required
            aria-invalid={state.fieldErrors['name'] ? true : undefined}
            style={inputStyle(Boolean(state.fieldErrors['name']))}
          />
          {state.fieldErrors['name'] !== undefined && (
            <p style={errorStyle}>{state.fieldErrors['name']}</p>
          )}
        </div>

        <div style={{ flex: '1 1 12rem', display: 'grid', gap: '0.25rem' }}>
          <label htmlFor={`cat-parent-${category.id}`} style={labelStyle}>Parent category</label>
          {hasChildren ? (
            <>
              {/*
                A category that already has sub-categories cannot itself become a
                child: its children would land two levels down. The database trigger
                refuses it and the action refuses it; here the control is disabled and
                says why, so nobody hits a save that cannot work.
              */}
              <input type="hidden" name="parentId" value="" />
              <select id={`cat-parent-${category.id}`} disabled style={inputStyle(false)}>
                <option>None - top-level category</option>
              </select>
              <p style={hintStyle}>
                This category has sub-categories, so it has to stay at the top level.
              </p>
            </>
          ) : (
            <>
              <select
                id={`cat-parent-${category.id}`}
                name="parentId"
                defaultValue={category.parentId ?? ''}
                style={inputStyle(Boolean(state.fieldErrors['parentId']))}
              >
                <option value="">None - top-level category</option>
                {parents.map((parent) => (
                  <option key={parent.id} value={parent.id}>{parent.name}</option>
                ))}
              </select>
              {state.fieldErrors['parentId'] !== undefined && (
                <p style={errorStyle}>{state.fieldErrors['parentId']}</p>
              )}
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" disabled={pending} style={primaryButtonStyle}>
          {pending ? 'Saving…' : 'Save category'}
        </button>
        <button type="button" onClick={onDone} style={secondaryButtonStyle}>
          Cancel
        </button>
      </div>
    </form>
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
  stationScoped,
  onDone,
}: {
  categoryId: string;
  stations: readonly MenuStation[];
  /** True for a station-scoped editor: they must pick one of their own stations. */
  stationScoped: boolean;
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
              defaultValue={stationScoped ? (stations[0]?.id ?? '') : ''}
              style={inputStyle(false)}
            >
              {!stationScoped && <option value="">Category default</option>}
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

      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
        Once the item is added, click its name on the list below to add variants, attach
        add-ons, track its stock, edit it or delete it.
      </p>
    </form>
  );
}
