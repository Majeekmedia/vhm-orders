/**
 * Menu category tree (sub-categories).
 *
 * ## Why this lives in lib and not in a page
 *
 * Four surfaces read the same category rows: the customer QR menu, the venue page, the
 * console menu editor and the staff take-order screen. Each needs the same answer to
 * "which children does this category have, in what order, and where do the items go".
 * One implementation means they cannot disagree, and it is pure so it is cheap to test.
 *
 * ## The rules
 *
 *   - One level only. A category's `parentId` is either null (top level) or the id of a
 *     top-level category. The database trigger enforces the same rule, so a malformed
 *     tree cannot be read here.
 *   - Sibling order is the order the rows were given (the query orders by `sort_order`).
 *     This function does not re-sort, so a caller that wants a different order can
 *     supply one without a second code path.
 *   - An orphan - a `parentId` that is not among the rows - is promoted to top level
 *     rather than dropped. Hiding a category's dishes because a parent was filtered out
 *     (hidden or archived) would take food off the menu silently, which is worse than
 *     the odd extra chip.
 */

/** A category row as it comes out of the database, before nesting. */
export interface FlatCategory<TItem> {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly items: readonly TItem[];
}

/** A category with its children resolved. Items stay on the node they belong to. */
export interface CategoryNode<TItem> extends FlatCategory<TItem> {
  readonly children: readonly CategoryNode<TItem>[];
}

/**
 * Nest a flat, sibling-ordered list into at most two levels.
 *
 * Siblings keep the order they arrived in. A node is a child of another only when its
 * parent exists AND is itself top-level; anything else is treated as top-level.
 */
export function buildCategoryTree<TItem>(
  rows: readonly FlatCategory<TItem>[],
): CategoryNode<TItem>[] {
  const byId = new Map(rows.map((row) => [row.id, row] as const));
  const childrenByParent = new Map<string, CategoryNode<TItem>[]>();
  const roots: CategoryNode<TItem>[] = [];

  // A node is top-level when it has no parent, the parent is missing, or the parent is
  // itself nested. That last case cannot be stored (the trigger refuses it), but a
  // corrupted row must not vanish.
  const isTopLevel = (row: FlatCategory<TItem>): boolean => {
    if (row.parentId === null) return true;
    if (row.parentId === row.id) return true;
    const parent = byId.get(row.parentId);
    if (!parent) return true;
    return parent.parentId !== null;
  };

  const nodes = new Map<string, CategoryNode<TItem>>();
  for (const row of rows) nodes.set(row.id, { ...row, children: [] });

  for (const row of rows) {
    const node = nodes.get(row.id)!;
    if (isTopLevel(row)) {
      roots.push(node);
    } else {
      const parentId = row.parentId!;
      const bucket = childrenByParent.get(parentId) ?? [];
      bucket.push(node);
      childrenByParent.set(parentId, bucket);
    }
  }

  /*
   * Children are attached by rebuilding each root with its resolved children, rather
   * than mutating the node's `children`. A mutable node here would be a second way to
   * change the tree after it was built, and the whole point of this module is that the
   * tree is a value.
   */
  return roots.map((root) => ({ ...root, children: childrenByParent.get(root.id) ?? [] }));
}

/**
 * Drop categories that would render as an empty heading.
 *
 * A category survives if it has items of its own OR at least one surviving child.
 * Recursion is one level, but written depth-first so a future change that allows
 * deeper nesting does not silently drop branches.
 */
export function pruneEmptyCategories<TItem>(
  tree: readonly CategoryNode<TItem>[],
): CategoryNode<TItem>[] {
  const keep: CategoryNode<TItem>[] = [];

  for (const node of tree) {
    const children = pruneEmptyCategories(node.children);
    if (node.items.length > 0 || children.length > 0) {
      keep.push({ ...node, children });
    }
  }

  return keep;
}

/** Every item in the tree, parent items first then each child's, in order. */
export function flattenCategoryItems<TItem>(
  tree: readonly CategoryNode<TItem>[],
): TItem[] {
  const items: TItem[] = [];
  for (const node of tree) {
    items.push(...node.items);
    items.push(...flattenCategoryItems(node.children));
  }
  return items;
}

/**
 * Every category as a flat, depth-first list, with its depth.
 *
 * The console and the staff screen want a flat list it can indent (console) or turn
 * into sectored headings (staff). Depth-first keeps a parent directly above its
 * children, which is what makes indentation read correctly.
 */
export interface FlatEntry<TItem> {
  readonly node: CategoryNode<TItem>;
  readonly depth: number;
}

export function flattenCategories<TItem>(
  tree: readonly CategoryNode<TItem>[],
): FlatEntry<TItem>[] {
  const out: FlatEntry<TItem>[] = [];
  for (const node of tree) {
    out.push({ node, depth: 0 });
    for (const child of node.children) out.push({ node: child, depth: 1 });
  }
  return out;
}

/**
 * The dishes to show for the customer menu's chip selection.
 *
 *   - no parent selected (`parentId === null`)  -> every dish
 *   - a sub-category selected (`subId` is a child of the parent) -> that child's dishes
 *   - a parent selected with no sub chosen      -> the parent's own dishes PLUS every
 *                                                  child's, so choosing "Drinks" does not
 *                                                  hide the drinks filed under "Alcoholic"
 *   - a stale `subId` (the child was removed)   -> falls back to the whole parent rather
 *                                                  than an empty menu
 *
 * This lives here, not in the component, because it is the rule that decides whether a
 * guest sees a dish at all - too important to exist only as a line inside a JSX file.
 */
export function selectCategoryItems<TItem>(
  tree: readonly CategoryNode<TItem>[],
  parentId: string | null,
  subId: string | null,
): TItem[] {
  if (parentId === null) return flattenCategoryItems(tree);

  const parent = tree.find((node) => node.id === parentId);
  if (!parent) return flattenCategoryItems(tree);

  if (subId !== null) {
    const sub = parent.children.find((child) => child.id === subId);
    if (sub) return [...sub.items];
  }

  return [...parent.items, ...parent.children.flatMap((child) => child.items)];
}

