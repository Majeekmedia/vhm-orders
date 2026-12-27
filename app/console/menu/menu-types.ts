/**
 * View types shared by the menu editor and the item panel.
 *
 * ## Why these are not all in `menu-manager.tsx`
 *
 * A `'use client'` module is not a type-only module: importing a type from it still
 * pulls the whole component graph into the import cycle when the panel and the manager
 * import each other. Types live here so both components can import them without a
 * cycle, and so the page has one obvious place to look for the shape it is building.
 */

/** One variant option, as the console reads it (FR-011). */
export interface MenuVariantView {
  readonly id: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly isDefault: boolean;
}

export interface MenuItemView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceKobo: number;
  readonly status: 'active' | 'hidden' | 'archived';
  readonly isStockTracked: boolean;
  readonly stockQty: number;
  readonly lowStockThreshold: number;
  /** The station this item is prepared at, or null when it has none. */
  readonly stationId: string | null;
  readonly stationName: string | null;
  /** The category the item sits in. Needed to move it between categories. */
  readonly categoryId: string;
  /** Variant options for this item, in menu order. Empty means a plain price. */
  readonly variants: readonly MenuVariantView[];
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
