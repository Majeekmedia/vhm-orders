/**
 * The menu category tree.
 *
 * The rules under test are the ones a wrong answer would make a menu lose dishes:
 *
 *   - sibling order is preserved
 *   - a parent keeps its own dishes AND its children's
 *   - a hidden parent does not take its child's dishes off the menu (the orphan is
 *     promoted, not dropped)
 *   - an empty heading is pruned, an empty parent with dishes below is not
 */

import { describe, expect, it } from 'vitest';
import {
  buildCategoryTree,
  flattenCategories,
  flattenCategoryItems,
  pruneEmptyCategories,
  selectCategoryItems,
  type FlatCategory,
} from './menu-tree';

const cat = (
  id: string,
  parentId: string | null = null,
  items: readonly string[] = [],
): FlatCategory<string> => ({ id, name: id, parentId, items });

describe('buildCategoryTree', () => {
  it('keeps a flat list flat', () => {
    const tree = buildCategoryTree([cat('starters'), cat('mains'), cat('drinks')]);

    expect(tree.map((node) => node.id)).toEqual(['starters', 'mains', 'drinks']);
    expect(tree.every((node) => node.children.length === 0)).toBe(true);
  });

  it('nests a sub-category under its parent, preserving sibling order', () => {
    const tree = buildCategoryTree([
      cat('drinks'),
      cat('alcoholic', 'drinks'),
      cat('non-alcoholic', 'drinks'),
      cat('mains'),
    ]);

    expect(tree.map((node) => node.id)).toEqual(['drinks', 'mains']);
    expect(tree[0]!.children.map((node) => node.id)).toEqual(['alcoholic', 'non-alcoholic']);
  });

  it('keeps a parent’s own dishes on the parent, not lumped onto a child', () => {
    const tree = buildCategoryTree([
      { id: 'drinks', name: 'Drinks', parentId: null, items: ['chapman'] },
      { id: 'alcoholic', name: 'Alcoholic', parentId: 'drinks', items: ['star'] },
    ]);

    expect(tree[0]!.items).toEqual(['chapman']);
    expect(tree[0]!.children[0]!.items).toEqual(['star']);
  });

  it('promotes an orphan to top level rather than dropping it', () => {
    // The parent is hidden, so it is not in the rows. The child’s dishes must still
    // reach the menu, or a hidden parent would silently delete food.
    const tree = buildCategoryTree([cat('alcoholic', 'drinks'), cat('mains')]);

    expect(tree.map((node) => node.id)).toEqual(['alcoholic', 'mains']);
  });

  it('promotes a child of a child (a malformed row) rather than losing it', () => {
    const tree = buildCategoryTree([
      cat('drinks'),
      cat('alcoholic', 'drinks'),
      cat('wine', 'alcoholic'),
    ]);

    const ids = flattenCategories(tree).map((entry) => entry.node.id);
    expect(ids).toContain('wine');
  });

  it('treats a self-parent as top level instead of looping', () => {
    const tree = buildCategoryTree([cat('loop', 'loop')]);

    expect(tree.map((node) => node.id)).toEqual(['loop']);
  });
});

describe('pruneEmptyCategories', () => {
  it('drops an empty category that has no children', () => {
    const tree = buildCategoryTree([cat('empty'), { id: 'mains', name: 'Mains', parentId: null, items: ['jollof'] }]);

    expect(pruneEmptyCategories(tree).map((node) => node.id)).toEqual(['mains']);
  });

  it('keeps an empty parent that has children with dishes', () => {
    const tree = buildCategoryTree([
      cat('drinks'),
      { id: 'alcoholic', name: 'Alcoholic', parentId: 'drinks', items: ['star'] },
    ]);

    const pruned = pruneEmptyCategories(tree);
    expect(pruned.map((node) => node.id)).toEqual(['drinks']);
    expect(pruned[0]!.children.map((node) => node.id)).toEqual(['alcoholic']);
  });

  it('drops an empty parent whose child is also empty', () => {
    const tree = buildCategoryTree([cat('drinks'), cat('alcoholic', 'drinks')]);

    expect(pruneEmptyCategories(tree)).toEqual([]);
  });
});

describe('flattenCategoryItems', () => {
  it('returns parent dishes before child dishes, in order', () => {
    const tree = buildCategoryTree([
      { id: 'drinks', name: 'Drinks', parentId: null, items: ['chapman'] },
      { id: 'alcoholic', name: 'Alcoholic', parentId: 'drinks', items: ['star', 'zobo'] },
    ]);

    expect(flattenCategoryItems(tree)).toEqual(['chapman', 'star', 'zobo']);
  });
});

describe('flattenCategories', () => {
  it('lists a parent then its children, with depth', () => {
    const tree = buildCategoryTree([
      cat('drinks'),
      cat('alcoholic', 'drinks'),
      cat('mains'),
    ]);

    expect(flattenCategories(tree).map((entry) => [entry.node.id, entry.depth])).toEqual([
      ['drinks', 0],
      ['alcoholic', 1],
      ['mains', 0],
    ]);
  });
});

describe('selectCategoryItems', () => {
  const tree = buildCategoryTree([
    { id: 'drinks', name: 'Drinks', parentId: null, items: ['chapman'] },
    { id: 'alcoholic', name: 'Alcoholic', parentId: 'drinks', items: ['star'] },
    { id: 'soft', name: 'Soft drinks', parentId: 'drinks', items: ['zobo'] },
    { id: 'mains', name: 'Mains', parentId: null, items: ['jollof'] },
  ]);

  it('shows every dish when no category is chosen', () => {
    expect(selectCategoryItems(tree, null, null)).toEqual([
      'chapman',
      'star',
      'zobo',
      'jollof',
    ]);
  });

  it('shows a parent’s own dishes plus every child’s when the parent is chosen', () => {
    // Choosing "Drinks" must not hide the drinks filed under "Alcoholic".
    expect(selectCategoryItems(tree, 'drinks', null)).toEqual(['chapman', 'star', 'zobo']);
  });

  it('shows only that child’s dishes when a sub-category is chosen', () => {
    expect(selectCategoryItems(tree, 'drinks', 'alcoholic')).toEqual(['star']);
  });

  it('falls back to the whole parent for a stale sub-category id', () => {
    expect(selectCategoryItems(tree, 'drinks', 'gone')).toEqual(['chapman', 'star', 'zobo']);
  });

  it('falls back to everything for a stale parent id rather than an empty menu', () => {
    expect(selectCategoryItems(tree, 'gone', null)).toEqual(['chapman', 'star', 'zobo', 'jollof']);
  });
});
