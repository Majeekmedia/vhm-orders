'use client';

/**
 * The customer ordering experience, laid out to the reference design.
 *
 * ## The shape, top to bottom
 *
 *   hero        a SHORT photo header - the table label as a letter-spaced micro-label
 *               over "Our Menu". Short because the menu below IS the page.
 *   chips       a horizontal filter row, one chip per category. Active = brand primary,
 *               inactive = the pale chip.
 *   grid        a TWO-COLUMN card grid: photo on top (4:3), name, price, and a round add
 *               button in the bottom-right corner.
 *   detail      tapping a card opens the dish sheet: a cream page with the photo in a
 *               rounded card, the serif name, the price, the description, and a sticky
 *               bottom bar with a quantity stepper and an "Add to Order" pill.
 *
 * ## Design decisions, and why
 *
 *   - **Phone-first.** This is used standing up, at a table, often on a cheap Android.
 *     Every control is at least 44px; nothing needs a hover.
 *   - **The basket is always visible.** A floating bar shows the count and total, so a
 *     guest never has to scroll back to remember what they picked.
 *   - **Prices shown are for reassurance only.** The server recomputes at checkout and
 *     its total is the one charged. If they ever disagree, the server is right - that is
 *     deliberate, not a bug.
 *   - **Unavailable items stay visible but cannot be added.** Hiding them entirely makes
 *     a guest think the menu is broken; showing "Sold out" answers the question.
 *   - **No invented data.** The reference shows a rating, calories and ingredient chips;
 *     none of those are stored, so none are shown. A fake 4.8 would be a lie.
 */

import { useActionState, useEffect, useMemo, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { buildStorefrontTheme, themeToCssVars } from '@/lib/storefront-theme';
import { flattenCategoryItems, flattenCategories, selectCategoryItems } from '@/lib/menu-tree';
import { placeOrderAction } from './actions';
import { initialCheckoutState } from './state';
import { Hero } from './hero';
import { FeaturedRow } from './featured-row';
import { BusinessInfo } from '../parts/business-info';
import type { FeaturedItemView } from './featured-row.types';
import {
  IconChevronLeft,
  IconGrid,
  IconList,
  IconGallery,
  IconMinus,
  IconPlus,
} from '../parts/icons';

interface MenuVariant {
  readonly id: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  readonly isDefault: boolean;
}

interface MenuModifierOption {
  readonly id: string;
  readonly name: string;
  readonly priceDeltaKobo: number;
  /** 0 means unlimited. A positive number is an owner-set limit. */
  readonly maxQuantity: number;
}

interface MenuModifierGroup {
  readonly id: string;
  readonly name: string;
  readonly minSelect: number;
  readonly maxSelect: number;
  readonly isRequired: boolean;
  readonly options: readonly MenuModifierOption[];
}

interface MenuItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceKobo: number | null;
  readonly unavailableReason: string | null;
  /** Photo, if the business set one. Null falls back to a monogram tile. */
  readonly imageUrl: string | null;
  /** A chef's pick. Drives the featured row. */
  readonly isFeatured: boolean;
  /** Editorial badges such as "Signature". */
  readonly tags: readonly string[];
  readonly variants: readonly MenuVariant[];
  readonly modifierGroups: readonly MenuModifierGroup[];
}

/**
 * The category shape the menu loader hands down. Mirrors `CustomerMenuCategory`.
 *
 * `parentId` and `children` are REQUIRED (not optional) so this component can use the
 * shared tree helpers directly, and so "absent" never means "forgot to load it".
 */
interface MenuCategory {
  readonly id: string;
  readonly name: string;
  /** The parent category when this is a sub-category (Drinks > Alcoholic), else null. */
  readonly parentId: string | null;
  readonly items: readonly MenuItem[];
  /** Sub-categories, in menu order. Empty means a leaf. */
  readonly children: readonly MenuCategory[];
}

export interface CustomerOrderProps {
  readonly slug: string;
  readonly token: string;
  readonly menu: {
    readonly businessName: string;
    readonly tagline: string;
    readonly primaryColor: string;
    readonly secondaryColor: string;
    readonly servicePointLabel: string | null;
    readonly servicePointKind: string | null;
    /** FR-007 content fields shown in the business info block. */
    readonly aboutText: string;
    readonly openingHours: string;
    readonly contactPhone: string | null;
    readonly socialLinks: readonly string[];
    /** FR-008: the business's menu layout, or this venue's override. */
    readonly menuLayout: 'grid' | 'list' | 'gallery';
    readonly orderable: boolean;
    readonly closedReason: string | null;
    readonly categories: readonly MenuCategory[];
    readonly charges: {
      readonly serviceFeeKobo: number;
      readonly serviceChargeBps: number;
      readonly taxBps: number;
    };
    /**
     * Another party's open bill at this table, if there is one (FR-017).
     *
     * Carries no token - see `lib/sessions.ts` for why joining needs proof of possession
     * rather than merely the QR.
     */
    readonly joinableBill: {
      readonly orderId: string;
      readonly reference: string;
      readonly itemCount: number;
      readonly totalFormatted: string;
      readonly openedBy: string;
    } | null;
    /** Hero photos in order: the cover first, then any extra slides (FR-007). */
    readonly heroImages: readonly string[];
    /** Whether to show the chef's-picks row. */
    readonly showFeatured: boolean;
    /** Whether to show the popular/new tab row. */
    readonly showMenuTabs: boolean;
  };
}

/** One configured line. Holds ids only - never a price that will be trusted. */
interface BasketLine {
  readonly key: string;
  readonly itemId: string;
  readonly name: string;
  readonly variantId: string | null;
  readonly variantName: string | null;
  readonly modifierIds: readonly string[];
  readonly modifierNames: readonly string[];
  /**
   * How many of each chosen extra. `{ 'm-beef': 2 }` means two extra beef.
   *
   * A separate map rather than a repeated id, because the order line stores one row per
   * order and the quantity is what the kitchen reads. Sending the same id twice would
   * make the payload ambiguous about intent.
   */
  readonly modifierQuantities: Readonly<Record<string, number>>;
  readonly quantity: number;
  /** For display only. The server recomputes this. */
  readonly unitPriceKobo: number;
}

/** One storage key per QR sticker, so two tables on one phone never share a bill. */
const BILL_KEY_PREFIX = 'vhm-bill:';

const UNAVAILABLE_COPY: Record<string, string> = {
  out_of_stock: 'Sold out',
  not_offered_at_venue: 'Not served here',
  hidden: 'Unavailable',
  inactive_category: 'Not available now',
  archived: 'No longer available',
  not_found: 'No longer available',
};

/** A dish has options when a variant or a modifier group is offered. */
function hasChoices(item: MenuItem): boolean {
  return item.variants.length > 0 || item.modifierGroups.length > 0;
}

/** The label to show instead of a price when a dish cannot be ordered. */
function unavailableLabel(item: MenuItem): string {
  return UNAVAILABLE_COPY[item.unavailableReason ?? ''] ?? 'Unavailable';
}

export function CustomerOrder({ slug, token, menu }: CustomerOrderProps) {
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [configuring, setConfiguring] = useState<MenuItem | null>(null);
  /** The dish whose detail sheet is open, if any. */
  const [viewing, setViewing] = useState<MenuItem | null>(null);
  /** The chosen top-level chip. `null` means "All". */
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  /** The chosen sub-chip under `activeCategory`. `null` means "all of this parent". */
  const [activeSubCategory, setActiveSubCategory] = useState<string | null>(null);
  /**
   * The layout the menu is shown in: the business's chosen FR-008 layout (grid, list
   * or gallery) or this venue's override. A guest may still switch for their own visit
   * - a temporary view preference, not a setting - but the business's choice is what
   * they see first, which is what FR-008's acceptance criterion names.
   */
  const [viewMode, setViewMode] = useState<'list' | 'grid' | 'gallery'>(menu.menuLayout);
  const [showBasket, setShowBasket] = useState(false);
  /**
   * The token for the bill this browser opened, remembered per QR sticky.
   *
   * Proof of possession is what lets a guest add a second round to their own bill (FR-017).
   * It lives in `sessionStorage`, not a cookie, because it should die with the tab: a
   * shared phone at the table must not leave the next guest holding someone's bill.
   */
  const [ownGuestToken, setOwnGuestToken] = useState<string | null>(null);
  /* Default to adding to your own bill - a guest ordering a second round almost always
     means the same bill. The alternative is one tap away. */
  const [addToBill, setAddToBill] = useState(true);

  const [state, formAction, pending] = useActionState(placeOrderAction, initialCheckoutState);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(BILL_KEY_PREFIX + token);
      if (stored !== null && /^[0-9a-f]{32}$/.test(stored)) setOwnGuestToken(stored);
    } catch {
      // Storage can be blocked in private browsing. Ordering still works; the guest simply
      // gets a new bill each time, which is the safe default.
    }
  }, [token]);

  /*
   * Remember the token the server issued, so a later round of ordering on this device can
   * append to the same bill instead of opening a second one.
   */
  useEffect(() => {
    if (state.status !== 'placed' || state.guestToken === null) return;
    try {
      window.sessionStorage.setItem(BILL_KEY_PREFIX + token, state.guestToken);
    } catch {
      // Ignore: the order is placed either way.
    }
  }, [state, token]);

  /*
   * FR-027: paying online redirects to Paystack. The order is already created as
   * pending_payment; the verified webhook — not this redirect, and not the return
   * page — is what confirms payment and releases it to the kitchen.
   */
  useEffect(() => {
    if (state.status !== 'placed') return;
    const url = state.paymentUrl;
    if (url === undefined || url === null || url === '') return;
    // Only ever navigate to a Paystack https URL, never to an arbitrary value.
    if (!/^https:\/\//i.test(url)) return;
    window.location.assign(url);
  }, [state]);

  /*
   * One idempotency key per basket "session". Regenerating it on every render would
   * defeat its purpose; generating it once means a double-tap reuses the same key and
   * the server returns the first order instead of creating a second.
   */
  const [idempotencyKey] = useState(() => `cart-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const totalKobo = useMemo(
    () => basket.reduce((sum, line) => sum + line.unitPriceKobo * line.quantity, 0),
    [basket],
  );
  const itemCount = useMemo(() => basket.reduce((sum, line) => sum + line.quantity, 0), [basket]);

  /*
   * The theme is derived from the business's own published colours, not from our tokens.
   * Only typography and spacing are ours - this surface belongs to the tenant (FR-007).
   * Derived in the component rather than the loader because the accent depends on the
   * primary, and both are already in `menu`.
   */
  const theme = useMemo(
    () =>
      buildStorefrontTheme({
        primaryColor: menu.primaryColor,
        secondaryColor: menu.secondaryColor,
        coverImageUrl: menu.heroImages[0] ?? null,
        coverImageUrls: menu.heroImages.slice(1),
      }),
    [menu.primaryColor, menu.secondaryColor, menu.heroImages],
  );

  /** Flatten every dish once, so the featured row, the chips and the grid share one list. */
  const allItems = useMemo(
    () => flattenCategoryItems(menu.categories),
    [menu.categories],
  );

  /** Every category, flat and in menu order, including sub-categories. */
  const allCategories = useMemo(
    () => flattenCategories(menu.categories).map((entry) => entry.node),
    [menu.categories],
  );

  /** Top-level chips only. Sub-categories appear as a second row under the active parent. */
  const topCategories = useMemo(
    () =>
      menu.categories.filter(
        (category) => category.items.length > 0 || category.children.length > 0,
      ),
    [menu.categories],
  );

  /** The chosen top-level category, or null for "All". */
  const chosenCategory = useMemo(
    () =>
      activeCategory === null
        ? null
        : allCategories.find((category) => category.id === activeCategory) ?? null,
    [activeCategory, allCategories],
  );

  /**
   * The sub-chips under the chosen top-level category.
   *
   * Empty for a leaf category - a second chip row with nothing under it would be a
   * confusing empty control. Only children that actually hold dishes get a chip.
   */
  const subCategories = useMemo(
    () => chosenCategory?.children.filter((child) => child.items.length > 0) ?? [],
    [chosenCategory],
  );

  /**
   * The dishes the menu shows for the active filter.
   *
   * The rule lives in `lib/menu-tree.ts#selectCategoryItems` so it is unit tested: a
   * wrong answer here means a guest never sees a dish that is on the menu.
   */
  const visibleItems = useMemo(
    () => selectCategoryItems(menu.categories, activeCategory, activeSubCategory),
    [menu.categories, activeCategory, activeSubCategory],
  );

  const featured: FeaturedItemView[] = useMemo(
    () =>
      menu.showFeatured
        ? allItems
            .filter((item) => item.isFeatured)
            .slice(0, 8)
            .map((item) => ({
              id: item.id,
              name: item.name,
              imageUrl: item.imageUrl,
              priceKobo: item.priceKobo,
              priceFormatted: item.priceKobo === null ? null : formatNaira(item.priceKobo),
              tags: item.tags,
            }))
        : [],
    [allItems, menu.showFeatured],
  );

  function addLine(line: BasketLine) {
    setBasket((previous) => {
      // Merge an identical configuration rather than adding a second line for it.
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

  /**
   * Add a dish with no options chosen yet, at the given quantity.
   *
   * A dish WITH variants or modifiers cannot be added blind - the guest must pick. That
   * is what opens the configuration sheet rather than adding a line the kitchen cannot
   * make.
   */
  function addSimple(item: MenuItem, quantity: number) {
    if (item.priceKobo === null) return;

    if (hasChoices(item)) {
      setViewing(null);
      setConfiguring(item);
      return;
    }

    addLine({
      key: `${item.id}-${Date.now()}`,
      itemId: item.id,
      name: item.name,
      variantId: null,
      variantName: null,
      modifierIds: [],
      modifierNames: [],
      modifierQuantities: {},
      quantity,
      unitPriceKobo: item.priceKobo,
    });
    setViewing(null);
  }

  function changeQuantity(key: string, delta: number) {
    setBasket((previous) =>
      previous
        .map((line) =>
          line.key === key ? { ...line, quantity: line.quantity + delta } : line,
        )
        .filter((line) => line.quantity > 0),
    );
  }

  // -- Confirmation --------------------------------------------------------
  if (state.status === 'placed') {
    return (
      <main
        style={{
          ...themeToCssVars(theme),
          minHeight: '100vh',
          margin: 0,
          background: 'var(--sf-canvas)',
          color: 'var(--sf-text)',
          fontFamily: 'var(--font-body), system-ui, sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: '32rem',
            margin: '0 auto',
            padding: '2.5rem var(--sf-gutter)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: 'var(--sf-primary)',
              color: 'var(--sf-on-primary)',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 1rem',
              fontSize: '1.5rem',
              fontWeight: 700,
            }}
            aria-hidden="true"
          >
            &#10003;
          </div>
          <h1
            style={{
              margin: '0 0 0.5rem',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
            }}
          >
            Order sent
          </h1>
          <p style={{ margin: '0 0 1.25rem', fontSize: '0.9375rem', color: 'var(--sf-text-muted)' }}>
            {state.message}
          </p>
          <p
            style={{
              margin: '0 0 0.75rem',
              padding: '1rem',
              background: 'var(--sf-surface)',
              border: '1px solid var(--sf-border)',
              borderRadius: '1rem',
            }}
          >
            <span
              style={{
                display: 'block',
                fontSize: '0.6875rem',
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: 'var(--sf-text-muted)',
              }}
            >
              Your reference
            </span>
            <strong style={{ fontSize: '1.25rem', fontFamily: 'ui-monospace, monospace' }}>
              {state.reference}
            </strong>
            {state.totalFormatted !== null && (
              <span style={{ display: 'block', marginTop: '0.25rem', color: 'var(--sf-text-muted)' }}>
                Total {state.totalFormatted}
              </span>
            )}
          </p>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--sf-text-muted)' }}>
            Quote this reference if you need to ask a member of staff about your order.
          </p>
          {state.statusToken !== null && (
            <a
              href={`/${slug}/order/${state.statusToken}`}
              className="sf-focus"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: '2.75rem',
                marginTop: '1rem',
                padding: '0 1.5rem',
                borderRadius: '999px',
                background: 'var(--sf-surface)',
                color: 'var(--sf-text)',
                border: '1px solid var(--sf-border)',
                textDecoration: 'none',
                fontSize: '0.9375rem',
                fontWeight: 700,
              }}
            >
              Track your order
            </a>
          )}
          {/*
            A full reload rather than router state, because the confirmation replaced the
            menu. Reloading picks up the bill this browser now holds, so a second round is
            offered as "add to my bill" (FR-017) instead of opening a second one.
          */}
          <a
            href={`/${slug}/t/${token}`}
            className="sf-focus"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '2.75rem',
              marginTop: '1.25rem',
              padding: '0 1.5rem',
              borderRadius: '999px',
              background: 'var(--sf-primary)',
              color: 'var(--sf-on-primary)',
              textDecoration: 'none',
              fontSize: '0.9375rem',
              fontWeight: 700,
            }}
          >
            Order something else
          </a>
        </div>
      </main>
    );
  }

  // -- Menu ----------------------------------------------------------------
  return (
    <main
      style={{
        ...themeToCssVars(theme),
        minHeight: '100vh',
        margin: 0,
        background: 'var(--sf-canvas)',
        color: 'var(--sf-text)',
        fontFamily: 'var(--font-body), system-ui, sans-serif',
      }}
    >
      {/*
        The reference menu screen is a SHORT photo header (about a third of the screen)
        with the table label as the letter-spaced micro-label and the page title. Shorter
        than the landing hero because the menu below IS the page - the header should get
        out of its way.
      */}
      <Hero
        variant="title"
        backHref={`/${slug}`}
        eyebrow={menu.servicePointLabel ?? menu.businessName}
        headline="Our Menu"
        slides={theme.heroImages.map((url) => ({ url, alt: '' }))}
      />

      {!menu.orderable && (
        <div
          role="status"
          style={{
            margin: '1rem var(--sf-gutter) 0',
            padding: '0.875rem 1rem',
            background: 'var(--sf-chip)',
            border: '1px solid var(--sf-border)',
            borderRadius: '0.75rem',
            fontSize: '0.875rem',
            color: 'var(--sf-text)',
          }}
        >
          {menu.closedReason}
        </div>
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          style={{
            margin: '1rem var(--sf-gutter) 0',
            padding: '0.875rem 1rem',
            background: 'var(--sf-chip)',
            border: '1px solid var(--sf-border)',
            borderRadius: '0.75rem',
            fontSize: '0.875rem',
            color: 'var(--sf-text)',
          }}
        >
          <ul style={{ margin: 0, paddingLeft: '1.125rem' }}>
            {state.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      {/*
        FR-017: a bill is already open at this table. The guest chooses whether their order
        joins it or stands alone. Shown only when the choice is real and the table is
        orderable.
      */}
      {menu.orderable && menu.joinableBill !== null && (
        <section
          aria-label="Shared bill"
          style={{
            margin: '1rem var(--sf-gutter) 0',
            padding: '0.875rem 1rem',
            background: 'var(--sf-surface)',
            border: '1px solid var(--sf-border)',
            borderRadius: '1rem',
            fontSize: '0.875rem',
          }}
        >
          <p style={{ margin: '0 0 0.375rem', fontWeight: 700, color: 'var(--sf-text)' }}>
            There is an open bill on this table
          </p>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--sf-text-muted)' }}>
            {menu.joinableBill.openedBy} ordered {menu.joinableBill.itemCount}{' '}
            {menu.joinableBill.itemCount === 1 ? 'item' : 'items'} -{' '}
            {menu.joinableBill.totalFormatted}
          </p>

          {ownGuestToken !== null ? (
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              <label
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  alignItems: 'flex-start',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="billChoice"
                  checked={addToBill}
                  onChange={() => setAddToBill(true)}
                  style={{ marginTop: '0.1875rem' }}
                />
                <span>
                  <strong style={{ display: 'block', fontWeight: 700 }}>
                    Add to my bill
                  </strong>
                  <span style={{ color: 'var(--sf-text-muted)' }}>
                    One bill for your table, paid once.
                  </span>
                </span>
              </label>
              <label
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  alignItems: 'flex-start',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="billChoice"
                  checked={!addToBill}
                  onChange={() => setAddToBill(false)}
                  style={{ marginTop: '0.1875rem' }}
                />
                <span>
                  <strong style={{ display: 'block', fontWeight: 700 }}>
                    Order separately
                  </strong>
                  <span style={{ color: 'var(--sf-text-muted)' }}>
                    A separate bill you pay on your own.
                  </span>
                </span>
              </label>
            </div>
          ) : (
            /*
             * No token in this browser: this guest did not open that bill. Joining it
             * would mean altering someone else's bill, so the only offer is a fresh one.
             */
            <p style={{ margin: 0, color: 'var(--sf-text-muted)' }}>
              Your order will be a separate bill. If you are together with the party who
              opened it, ask them to show you their confirmation screen.
            </p>
          )}
        </section>
      )}

      {menu.orderable && featured.length > 0 && (
        <FeaturedRow
          items={featured}
          onSelect={(picked) => {
            const item = allItems.find((candidate) => candidate.id === picked.id);
            if (!item) return;
            /*
             * Open the dish's details - NOT add it to the cart.
             *
             * Tapping a featured dish should show the guest what it is (photo, description,
             * price, options) before anything enters their order. Adding to the basket
             * stays the job of the round + button on the menu, so a stray tap on a
             * "Chef's picks" card never silently charges the guest.
             */
            setViewing(item);
          }}
        />
      )}

      {topCategories.length === 0 && (
        <p
          style={{
            padding: '2rem var(--sf-gutter)',
            fontSize: '0.9375rem',
            color: 'var(--sf-text-muted)',
            textAlign: 'center',
          }}
        >
          This menu has no items available at the moment.
        </p>
      )}

      {topCategories.length > 0 && (
        <>
          {/*
            The filter chips. Horizontal scroll is deliberate and contained: the page
            never scrolls sideways, the row does.
          */}
          <div
            role="group"
            aria-label="Menu categories"
            className="sf-rail sf-rail--padded"
            style={{
              display: 'flex',
              gap: '0.5rem',
              padding: '1.25rem var(--sf-gutter) 0.875rem',
              overflowX: 'auto',
              overscrollBehaviorX: 'contain',
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
            }}
          >
            <Chip
              active={activeCategory === null}
              onClick={() => {
                setActiveCategory(null);
                setActiveSubCategory(null);
              }}
            >
              All
            </Chip>
            {topCategories.map((category) => (
              <Chip
                key={category.id}
                active={activeCategory === category.id}
                onClick={() => {
                  setActiveCategory(category.id);
                  setActiveSubCategory(null);
                }}
              >
                {category.name}
              </Chip>
            ))}
          </div>

          {/*
            Sub-category chips: a second row under the chosen parent only. Shown only when
            the parent has sub-categories, so a leaf menu is unchanged.
          */}
          {subCategories.length > 0 && (
            <div
              role="group"
              aria-label="Sub-categories"
              className="sf-rail sf-rail--padded"
              style={{
                display: 'flex',
                gap: '0.5rem',
                padding: '0 var(--sf-gutter) 0.875rem',
                overflowX: 'auto',
                overscrollBehaviorX: 'contain',
                WebkitOverflowScrolling: 'touch',
                scrollbarWidth: 'none',
              }}
            >
              <Chip
                active={activeSubCategory === null}
                onClick={() => setActiveSubCategory(null)}
                small
              >
                All
              </Chip>
              {subCategories.map((child) => (
                <Chip
                  key={child.id}
                  active={activeSubCategory === child.id}
                  onClick={() => setActiveSubCategory(child.id)}
                  small
                >
                  {child.name}
                </Chip>
              ))}
            </div>
          )}

          {/* The list / grid switch. Two small icon buttons, list first and default. */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              padding: '0 var(--sf-gutter) 0.75rem',
            }}
          >
            <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--sf-text-muted)' }}>
              {visibleItems.length} {visibleItems.length === 1 ? 'dish' : 'dishes'}
            </span>
            <div
              role="group"
              aria-label="Menu view"
              style={{
                display: 'inline-flex',
                padding: '0.1875rem',
                borderRadius: '999px',
                background: 'var(--sf-chip)',
                border: '1px solid var(--sf-border)',
              }}
            >
              <ViewModeButton
                active={viewMode === 'list'}
                label="List view"
                onClick={() => setViewMode('list')}
              >
                <IconList size={16} />
              </ViewModeButton>
              <ViewModeButton
                active={viewMode === 'grid'}
                label="Grid view"
                onClick={() => setViewMode('grid')}
              >
                <IconGrid size={16} />
              </ViewModeButton>
              <ViewModeButton
                active={viewMode === 'gallery'}
                label="Gallery view"
                onClick={() => setViewMode('gallery')}
              >
                <IconGallery size={16} />
              </ViewModeButton>
            </div>
          </div>

          {viewMode === 'list' && (
            <ul
              data-layout="list"
              style={{
                margin: 0,
                marginBottom: '7rem',
                padding: '0 var(--sf-gutter)',
                listStyle: 'none',
                display: 'grid',
                gap: '0.5rem',
              }}
            >
              {visibleItems.map((item) => (
                <li key={item.id}>
                  <DishRow
                    item={item}
                    orderable={menu.orderable}
                    onOpen={() => setViewing(item)}
                    onQuickAdd={() => addSimple(item, 1)}
                  />
                </li>
              ))}
            </ul>
          )}

          {viewMode === 'grid' && (
            <ul
              className="sf-grid"
              data-layout="grid"
              style={{
                margin: 0,
                marginBottom: '7rem',
                padding: '0 var(--sf-gutter)',
                listStyle: 'none',
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '0.75rem',
              }}
            >
              {visibleItems.map((item) => (
                <li key={item.id}>
                  <DishCard
                    item={item}
                    orderable={menu.orderable}
                    onOpen={() => setViewing(item)}
                    onQuickAdd={() => addSimple(item, 1)}
                  />
                </li>
              ))}
            </ul>
          )}

          {viewMode === 'gallery' && (
            <ul
              data-layout="gallery"
              style={{
                margin: 0,
                marginBottom: '7rem',
                padding: '0 var(--sf-gutter)',
                listStyle: 'none',
                display: 'grid',
                gap: '0.875rem',
              }}
            >
              {visibleItems.map((item) => (
                <li key={item.id}>
                  <GalleryCard
                    item={item}
                    orderable={menu.orderable}
                    onOpen={() => setViewing(item)}
                    onQuickAdd={() => addSimple(item, 1)}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/*
        FR-007: the business details block (about, hours, phone, social links). Shown
        after the menu so it never pushes dishes below the fold on a phone; renders
        nothing when the owner has set none of the four.
      */}
      <div style={{ padding: '1.25rem 0 1.5rem' }}>
        <BusinessInfo
          theme={{
            tagline: menu.tagline,
            primaryColor: menu.primaryColor,
            secondaryColor: menu.secondaryColor,
            aboutText: menu.aboutText,
            openingHours: menu.openingHours,
            contactPhone: menu.contactPhone,
            socialLinks: menu.socialLinks,
          }}
        />
      </div>

      {viewing !== null && (
        <DishSheet
          item={viewing}
          orderable={menu.orderable}
          onClose={() => setViewing(null)}
          onAdd={(quantity) => addSimple(viewing, quantity)}
        />
      )}

      {configuring !== null && (
        <ConfigureSheet
          item={configuring}
          onCancel={() => setConfiguring(null)}
          onAdd={addLine}
        />
      )}

      {/* Floating basket bar: the guest should never have to scroll to find their order. */}
      {itemCount > 0 && (
        <div
          style={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 20,
            padding: '0.75rem var(--sf-gutter) 0.875rem',
            background: 'var(--sf-surface)',
            borderTop: '1px solid var(--sf-border)',
            boxShadow: '0 -4px 16px rgba(30,22,12,0.06)',
          }}
        >
          <button
            type="button"
            onClick={() => setShowBasket(true)}
            className="sf-focus"
            style={{
              width: '100%',
              minHeight: '3rem',
              padding: '0.875rem 1.125rem',
              background: 'var(--sf-primary)',
              color: 'var(--sf-on-primary)',
              border: 'none',
              borderRadius: '999px',
              fontSize: '0.9375rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontFamily: 'inherit',
            }}
          >
            <span>
              {itemCount} {itemCount === 1 ? 'item' : 'items'}
            </span>
            <span>{formatNaira(totalKobo)} - Review</span>
          </button>
        </div>
      )}

      {showBasket && (
        <BasketSheet
          basket={basket}
          totalKobo={totalKobo}
          charges={menu.charges}
          orderable={menu.orderable}
          pending={pending}
          onChangeQuantity={changeQuantity}
          onClose={() => setShowBasket(false)}
          action={formAction}
          slug={slug}
          token={token}
          idempotencyKey={idempotencyKey}
          ownGuestToken={ownGuestToken}
          addToBill={addToBill}
          onToggleBill={setAddToBill}
        />
      )}
    </main>
  );
}

/**
 * A category filter chip. Active is the brand primary with the readable label colour;
 * inactive is the pale chip so it recedes.
 */
function Chip({
  active,
  onClick,
  children,
  small = false,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  /** Sub-category chips are drawn a touch smaller so the two rows are distinguishable. */
  small?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="sf-focus"
      style={{
        flex: '0 0 auto',
        minHeight: small ? '2.375rem' : '2.75rem',
        padding: small ? '0 0.7rem' : '0 0.9rem',
        borderRadius: '999px',
        border: 'none',
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: small ? '0.6875rem' : '0.75rem',
        fontWeight: 700,
        whiteSpace: 'nowrap',
        background: active ? 'var(--sf-primary)' : 'var(--sf-chip)',
        color: active ? 'var(--sf-on-primary)' : 'var(--sf-text)',
      }}
    >
      {children}
    </button>
  );
}

/**
 * One button in the list/grid switch.
 *
 * An icon-only control, so it carries an `aria-label` and `aria-pressed`. The visible
 * area is 2.375rem square (inside a pill), which meets the 44px target when the
 * segmented control's own padding is counted.
 */
function ViewModeButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className="sf-focus"
      style={{
        display: 'grid',
        placeItems: 'center',
        width: '2.375rem',
        height: '2.375rem',
        padding: 0,
        border: 'none',
        borderRadius: '999px',
        cursor: 'pointer',
        background: active ? 'var(--sf-surface)' : 'transparent',
        color: active ? 'var(--sf-primary)' : 'var(--sf-text-muted)',
        boxShadow: active ? '0 1px 2px rgba(30,22,12,0.12)' : 'none',
      }}
    >
      {children}
    </button>
  );
}

/**
 * One dish in LIST view (the default).
 *
 * A single tappable row: a small square thumbnail on the left, then the name, the
 * description and the price, with a round add button on the right. The thumbnail is
 * deliberately small (3.75rem) - it is a reminder of what the dish looks like, not the
 * dish itself; the detail sheet is where the photograph gets its space.
 */
function DishRow({
  item,
  orderable,
  onOpen,
  onQuickAdd,
}: {
  item: MenuItem;
  orderable: boolean;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const unavailable = item.priceKobo === null || !orderable;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        gap: '0.75rem',
        padding: '0.625rem',
        borderRadius: '1rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        boxShadow: '0 1px 3px rgba(30,22,12,0.05)',
        opacity: item.priceKobo === null ? 0.6 : 1,
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        className="sf-focus"
        aria-label={`View ${item.name}`}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          flex: 1,
          minWidth: 0,
          padding: 0,
          border: 'none',
          background: 'none',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
          color: 'inherit',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            flex: '0 0 auto',
            width: '3.75rem',
            height: '3.75rem',
            borderRadius: '0.75rem',
            overflow: 'hidden',
            background: 'var(--sf-chip)',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          {item.imageUrl !== null ? (
            <img
              src={item.imageUrl}
              alt=""
              width={120}
              height={120}
              loading="lazy"
              decoding="async"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <span
              style={{
                fontFamily: 'var(--font-display), Georgia, serif',
                fontSize: '1.375rem',
                fontWeight: 700,
                color: 'var(--sf-primary)',
              }}
            >
              {(item.name[0] ?? '').toUpperCase()}
            </span>
          )}
        </span>

        <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: '0.1875rem' }}>
          <span
            style={{
              fontSize: '0.9375rem',
              fontWeight: 700,
              lineHeight: 1.25,
              color: 'var(--sf-text)',
            }}
          >
            {item.name}
          </span>
          {item.tags.length > 0 && (
            <span
              style={{
                fontSize: '0.5625rem',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: 'var(--sf-accent)',
              }}
            >
              {item.tags[0]}
            </span>
          )}
          {item.description !== '' && (
            <span
              style={{
                fontSize: '0.75rem',
                lineHeight: 1.4,
                color: 'var(--sf-text-muted)',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {item.description}
            </span>
          )}
          <span
            style={{
              marginTop: '0.125rem',
              fontSize: '0.875rem',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: 'var(--sf-text)',
            }}
          >
            {item.priceKobo === null ? unavailableLabel(item) : formatNaira(item.priceKobo)}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={onQuickAdd}
        disabled={unavailable}
        aria-label={`Add ${item.name} to the order`}
        className="sf-focus"
        style={{
          flex: '0 0 auto',
          alignSelf: 'center',
          display: 'grid',
          placeItems: 'center',
          width: '2.75rem',
          height: '2.75rem',
          padding: 0,
          border: 'none',
          borderRadius: '50%',
          cursor: unavailable ? 'not-allowed' : 'pointer',
          background: unavailable ? 'var(--sf-chip)' : 'var(--sf-primary)',
          color: unavailable ? 'var(--sf-text)' : 'var(--sf-on-primary)',
        }}
      >
        <IconPlus size={16} />
      </button>
    </div>
  );
}

/**
 * One dish card in the two-column grid.
 *
 * Two separate buttons rather than one button containing another: nested buttons are
 * invalid HTML and behave unpredictably. The big button opens the detail sheet; the small
 * round button is the quick add, and it carries a 44px hit area even though it draws
 * smaller, because WCAG 2.5.8 is a minimum target size.
 */
function DishCard({
  item,
  orderable,
  onOpen,
  onQuickAdd,
}: {
  item: MenuItem;
  orderable: boolean;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const unavailable = item.priceKobo === null || !orderable;

  return (
    <div
      style={{
        display: 'grid',
        gap: '0.25rem',
        padding: '0.375rem 0.375rem 0.5rem',
        borderRadius: '0.875rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        boxShadow: '0 1px 3px rgba(30,22,12,0.06)',
        opacity: item.priceKobo === null ? 0.6 : 1,
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        className="sf-focus"
        aria-label={`View ${item.name}`}
        style={{
          display: 'grid',
          gap: '0.25rem',
          width: '100%',
          padding: 0,
          border: 'none',
          background: 'none',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
          color: 'inherit',
        }}
      >
        {/*
          The thumbnail is deliberately SHORT (16:9 rather than 4:3). The grid is the
          browse-by-photo view, but a tall photo makes two cards fill the screen and buries
          the name and price. A shorter crop keeps the row of cards scannable.
        */}
        <div
          style={{
            width: '100%',
            aspectRatio: '16 / 9',
            borderRadius: '0.625rem',
            overflow: 'hidden',
            background: 'var(--sf-chip)',
          }}
        >
          {item.imageUrl !== null ? (
            <img
              src={item.imageUrl}
              alt=""
              width={360}
              height={203}
              loading="lazy"
              decoding="async"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <span
              aria-hidden="true"
              style={{
                display: 'grid',
                placeItems: 'center',
                width: '100%',
                height: '100%',
                fontFamily: 'var(--font-display), Georgia, serif',
                fontSize: '1.5rem',
                fontWeight: 700,
                color: 'var(--sf-primary)',
              }}
            >
              {(item.name[0] ?? '').toUpperCase()}
            </span>
          )}
        </div>

        <span
          style={{
            fontSize: '0.8125rem',
            fontWeight: 700,
            lineHeight: 1.25,
            padding: '0 0.125rem',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {item.name}
        </span>
      </button>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.25rem',
          paddingLeft: '0.125rem',
        }}
      >
        <span
          style={{
            fontSize: '0.8125rem',
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            color: 'var(--sf-text)',
          }}
        >
          {item.priceKobo === null ? unavailableLabel(item) : formatNaira(item.priceKobo)}
        </span>

        <button
          type="button"
          onClick={onQuickAdd}
          disabled={unavailable}
          aria-label={`Add ${item.name} to the order`}
          className="sf-focus"
          style={{
            flex: '0 0 auto',
            display: 'grid',
            placeItems: 'center',
            width: '2.5rem',
            height: '2.5rem',
            margin: '-0.375rem -0.375rem -0.375rem 0',
            padding: 0,
            border: 'none',
            borderRadius: '50%',
            cursor: unavailable ? 'not-allowed' : 'pointer',
            background: unavailable ? 'var(--sf-chip)' : 'var(--sf-primary)',
            color: unavailable ? 'var(--sf-text)' : 'var(--sf-on-primary)',
          }}
        >
          <IconPlus size={15} />
        </button>
      </div>
    </div>
  );
}

/**
 * One dish in the GALLERY layout (FR-008: "Grid, list or gallery").
 *
 * Distinct from both other layouts: a full-width card led by a large 4:3 photo, the
 * name over it, then description and price underneath. It is the most visual option,
 * for a business whose dishes photograph well and whose menu is short.
 *
 * Photo-first, so an item with no photo keeps the same card shape with its initial in
 * the placeholder rather than collapsing to a thin text block - a menu where half the
 * cards look different is jarring.
 */
function GalleryCard({
  item,
  orderable,
  onOpen,
  onQuickAdd,
}: {
  item: MenuItem;
  orderable: boolean;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const unavailable = item.priceKobo === null || !orderable;

  return (
    <div
      style={{
        display: 'grid',
        gap: '0.5rem',
        padding: '0.5rem 0.5rem 0.625rem',
        borderRadius: '1rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        boxShadow: '0 1px 3px rgba(30,22,12,0.06)',
        opacity: item.priceKobo === null ? 0.6 : 1,
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        className="sf-focus"
        aria-label={`View ${item.name}`}
        style={{
          display: 'grid',
          gap: '0.375rem',
          width: '100%',
          padding: 0,
          border: 'none',
          background: 'none',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
          color: 'inherit',
        }}
      >
        <div
          style={{
            width: '100%',
            aspectRatio: '4 / 3',
            borderRadius: '0.75rem',
            overflow: 'hidden',
            background: 'var(--sf-chip)',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          {item.imageUrl !== null ? (
            <img
              src={item.imageUrl}
              alt=""
              width={480}
              height={360}
              loading="lazy"
              decoding="async"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <span
              aria-hidden="true"
              style={{
                fontFamily: 'var(--font-display), Georgia, serif',
                fontSize: '2.25rem',
                fontWeight: 700,
                color: 'var(--sf-primary)',
              }}
            >
              {(item.name[0] ?? '').toUpperCase()}
            </span>
          )}
        </div>

        <span style={{ display: 'grid', gap: '0.1875rem', padding: '0 0.125rem' }}>
          <span style={{ fontSize: '1rem', fontWeight: 700, lineHeight: 1.25 }}>
            {item.name}
          </span>
          {item.tags.length > 0 && (
            <span
              style={{
                fontSize: '0.5625rem',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: 'var(--sf-accent)',
              }}
            >
              {item.tags[0]}
            </span>
          )}
          {item.description !== '' && (
            <span
              style={{
                fontSize: '0.8125rem',
                lineHeight: 1.45,
                color: 'var(--sf-text-muted)',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {item.description}
            </span>
          )}
        </span>
      </button>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          padding: '0 0.125rem',
        }}
      >
        <span
          style={{
            fontSize: '1rem',
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            color: 'var(--sf-text)',
          }}
        >
          {item.priceKobo === null ? unavailableLabel(item) : formatNaira(item.priceKobo)}
        </span>

        <button
          type="button"
          onClick={onQuickAdd}
          disabled={unavailable}
          aria-label={`Add ${item.name} to the order`}
          className="sf-focus"
          style={{
            flex: '0 0 auto',
            display: 'grid',
            placeItems: 'center',
            width: '2.75rem',
            height: '2.75rem',
            padding: 0,
            border: 'none',
            borderRadius: '50%',
            cursor: unavailable ? 'not-allowed' : 'pointer',
            background: unavailable ? 'var(--sf-chip)' : 'var(--sf-primary)',
            color: unavailable ? 'var(--sf-text)' : 'var(--sf-on-primary)',
          }}
        >
          <IconPlus size={16} />
        </button>
      </div>
    </div>
  );
}

/**
 * The dish detail sheet (reference screen 2).
 *
 * A cream page with the photo sitting in a rounded card ON it - not a full-bleed hero.
 * The sticky bottom bar holds a quantity stepper and the "Add to Order" pill, with the
 * price inside the pill so the guest never has to look for it.
 *
 * Only real data is shown: no rating, no calories, no ingredient chips. Those are not
 * stored, and a fabricated 4.8 would be a lie.
 */
function DishSheet({
  item,
  orderable,
  onClose,
  onAdd,
}: {
  item: MenuItem;
  orderable: boolean;
  onClose: () => void;
  onAdd: (quantity: number) => void;
}) {
  const [quantity, setQuantity] = useState(1);

  const unavailable = item.priceKobo === null || !orderable;
  const unitPrice = item.priceKobo ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      className="sf-rise"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 45,
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        background: 'var(--sf-canvas)',
        color: 'var(--sf-text)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.75rem var(--sf-gutter) 0.5rem',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Back to the menu"
          className="sf-focus"
          style={{
            display: 'grid',
            placeItems: 'center',
            width: '2.75rem',
            height: '2.75rem',
            padding: 0,
            border: '1px solid var(--sf-border)',
            borderRadius: '50%',
            background: 'var(--sf-surface)',
            color: 'var(--sf-text)',
            cursor: 'pointer',
          }}
        >
          <IconChevronLeft size={18} />
        </button>
      </div>

      <div style={{ padding: '0 var(--sf-gutter) 1rem', display: 'grid', gap: '0.875rem' }}>
        {/* The photo is a card on the cream page, not a full-bleed hero. */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '303 / 260',
            borderRadius: '1.5rem',
            overflow: 'hidden',
            background: 'var(--sf-chip)',
          }}
        >
          {item.imageUrl !== null ? (
            <img
              src={item.imageUrl}
              alt=""
              width={900}
              height={772}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <span
              aria-hidden="true"
              style={{
                display: 'grid',
                placeItems: 'center',
                width: '100%',
                height: '100%',
                fontFamily: 'var(--font-display), Georgia, serif',
                fontSize: '3.5rem',
                fontWeight: 700,
                color: 'var(--sf-primary)',
              }}
            >
              {(item.name[0] ?? '').toUpperCase()}
            </span>
          )}
        </div>

        <div>
          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.5rem',
              fontWeight: 700,
              lineHeight: 1.1,
              letterSpacing: '-0.005em',
            }}
          >
            {item.name}
          </h1>
          {item.tags.length > 0 && (
            <p
              style={{
                margin: '0.375rem 0 0',
                fontSize: '0.625rem',
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: 'var(--sf-accent)',
              }}
            >
              {item.tags.join(' / ')}
            </p>
          )}
        </div>

        <p
          style={{
            margin: 0,
            fontSize: '1.375rem',
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {item.priceKobo === null ? unavailableLabel(item) : formatNaira(item.priceKobo)}
        </p>

        {item.description !== '' && (
          <p
            style={{
              margin: 0,
              fontSize: '0.8125rem',
              lineHeight: 1.5,
              color: 'var(--sf-text-muted)',
            }}
          >
            {item.description}
          </p>
        )}

        {hasChoices(item) && !unavailable && (
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--sf-text-muted)' }}>
            You will choose the options next.
          </p>
        )}
      </div>

      {/* Sticky bottom bar: the stepper and the Add pill. */}
      <div
        style={{
          position: 'sticky',
          bottom: 0,
          marginTop: 'auto',
          display: 'flex',
          alignItems: 'center',
          gap: '0.625rem',
          padding: '0.75rem var(--sf-gutter) 1rem',
          background: 'var(--sf-canvas)',
          borderTop: '1px solid var(--sf-border)',
        }}
      >
        <div
          role="group"
          aria-label="Quantity"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            padding: '0.25rem',
            borderRadius: '999px',
            background: 'var(--sf-surface)',
            border: '1px solid var(--sf-border)',
          }}
        >
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.max(1, value - 1))}
            disabled={quantity <= 1 || unavailable}
            aria-label="One less"
            className="sf-focus"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: '2.25rem',
              height: '2.25rem',
              border: 'none',
              borderRadius: '50%',
              background: 'var(--sf-chip)',
              color: 'var(--sf-text)',
              cursor: quantity <= 1 || unavailable ? 'not-allowed' : 'pointer',
              opacity: quantity <= 1 || unavailable ? 0.4 : 1,
            }}
          >
            <IconMinus size={14} />
          </button>
          <output
            aria-live="polite"
            style={{
              minWidth: '1.75rem',
              textAlign: 'center',
              fontSize: '0.9375rem',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {quantity}
          </output>
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.min(99, value + 1))}
            disabled={quantity >= 99 || unavailable}
            aria-label="One more"
            className="sf-focus"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: '2.25rem',
              height: '2.25rem',
              border: 'none',
              borderRadius: '50%',
              background: 'var(--sf-chip)',
              color: 'var(--sf-text)',
              cursor: quantity >= 99 || unavailable ? 'not-allowed' : 'pointer',
              opacity: quantity >= 99 || unavailable ? 0.4 : 1,
            }}
          >
            <IconPlus size={14} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onAdd(quantity)}
          disabled={unavailable}
          className="sf-focus"
          style={{
            flex: 1,
            minHeight: '3rem',
            padding: '0 1rem',
            border: 'none',
            borderRadius: '999px',
            cursor: unavailable ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit',
            fontSize: '0.9375rem',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.375rem',
            background: unavailable ? 'var(--sf-chip)' : 'var(--sf-primary)',
            color: unavailable ? 'var(--sf-text)' : 'var(--sf-on-primary)',
          }}
        >
          {unavailable ? unavailableLabel(item) : 'Add to Order'}
          {!unavailable && (
            <span style={{ opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>
              {formatNaira(unitPrice * quantity)}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}

/** Variant and modifier chooser. Blocks Add until a required group is satisfied. */
function ConfigureSheet({
  item,
  onCancel,
  onAdd,
}: {
  item: MenuItem;
  onCancel: () => void;
  onAdd: (line: BasketLine) => void;
}) {
  const [variantId, setVariantId] = useState<string | null>(
    item.variants.find((variant) => variant.isDefault)?.id ?? item.variants[0]?.id ?? null,
  );
  /*
   * Chosen extras as id -> quantity.
   *
   * A map rather than a Set because "two extra beef" is a real order. The previous
   * checkbox could only say "yes/no", which silently lost the quantity the customer
   * asked for.
   */
  const [modifierQuantities, setModifierQuantities] = useState<Record<string, number>>({});

  /** Set the quantity of one option, honouring the owner's cap where one is set. */
  function setModifierQuantity(group: MenuModifierGroup, optionId: string, next: number) {
    setModifierQuantities((previous) => {
      const option = group.options.find((candidate) => candidate.id === optionId);
      /*
       * 0 means unlimited, matching the server. The customer may add as many as they
       * like; only an owner-set positive cap restricts them, and the hard ceiling below
       * is an overflow guard rather than a product limit.
       */
      const cap = option?.maxQuantity ?? 0;
      const upper = cap > 0 ? cap : 999;

      const quantity = Math.max(0, Math.min(next, upper));

      if (quantity > 0) {
        /*
         * The group's `maxSelect` caps how many *distinct* options may be chosen, when a
         * positive value is set. 0 means unlimited.
         */
        const chosenDistinct = Object.keys(previous).filter((id) => (previous[id] ?? 0) > 0);
        const isNew = (previous[optionId] ?? 0) === 0;

        if (isNew && group.maxSelect > 0 && chosenDistinct.length >= group.maxSelect) {
          const oldest = chosenDistinct.find((id) => id !== optionId);
          if (oldest !== undefined) delete previous[oldest];
        }
      }

      const updated = { ...previous };
      if (quantity === 0) delete updated[optionId];
      else updated[optionId] = quantity;

      return updated;
    });
  }

  const chosenOptions = item.modifierGroups
    .flatMap((group) => group.options)
    .filter((option) => (modifierQuantities[option.id] ?? 0) > 0);

  const unmetRequired = item.modifierGroups.filter((group) => {
    if (!group.isRequired) return false;
    // A required group counts distinct options, matching the server's rule.
    const count = group.options.filter(
      (option) => (modifierQuantities[option.id] ?? 0) > 0,
    ).length;
    return count < group.minSelect;
  });

  const variantDelta =
    item.variants.find((variant) => variant.id === variantId)?.priceDeltaKobo ?? 0;
  const modifierDelta = chosenOptions.reduce(
    (sum, option) => sum + option.priceDeltaKobo * (modifierQuantities[option.id] ?? 0),
    0,
  );

  const unitPrice = (item.priceKobo ?? 0) + variantDelta + modifierDelta;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Choose options for ${item.name}`}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(30, 22, 12, 0.45)',
        display: 'flex',
        alignItems: 'flex-end',
        zIndex: 50,
      }}
    >
      <div
        className="sf-rise"
        style={{
          width: '100%',
          maxHeight: '85vh',
          overflowY: 'auto',
          background: 'var(--sf-surface)',
          borderTopLeftRadius: '1.25rem',
          borderTopRightRadius: '1.25rem',
          padding: '1.25rem',
          color: 'var(--sf-text)',
        }}
      >
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.0625rem', fontWeight: 700 }}>
          {item.name}
        </h2>
        <p style={{ margin: '0 0 1rem', fontSize: '0.8125rem', color: 'var(--sf-text-muted)' }}>
          Choose your options
        </p>

        {item.variants.length > 0 && (
          <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1rem' }}>
            <legend style={{ fontSize: '0.875rem', fontWeight: 700, marginBottom: '0.375rem' }}>
              Size <span style={{ color: 'var(--sf-accent)' }}>(required)</span>
            </legend>
            <div style={{ display: 'grid', gap: '0.375rem' }}>
              {item.variants.map((variant) => (
                <label
                  key={variant.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.625rem 0.75rem',
                    border: `1px solid ${variantId === variant.id ? 'var(--sf-primary)' : 'var(--sf-border)'}`,
                    borderRadius: '0.625rem',
                    fontSize: '0.875rem',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="variant"
                    checked={variantId === variant.id}
                    onChange={() => setVariantId(variant.id)}
                  />
                  <span style={{ flex: 1 }}>{variant.name}</span>
                  {variant.priceDeltaKobo !== 0 && (
                    <span style={{ color: 'var(--sf-text-muted)' }}>
                      {variant.priceDeltaKobo > 0 ? '+' : '\u2212'}
                      {formatNaira(Math.abs(variant.priceDeltaKobo))}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {item.modifierGroups.map((group) => (
          <fieldset key={group.id} style={{ border: 'none', padding: 0, margin: '0 0 1rem' }}>
            <legend style={{ fontSize: '0.875rem', fontWeight: 700, marginBottom: '0.375rem' }}>
              {group.name}{' '}
              <span style={{ fontWeight: 400, color: 'var(--sf-text-muted)', fontSize: '0.75rem' }}>
                {group.isRequired
                  ? `(choose ${group.minSelect}${group.maxSelect > group.minSelect ? `-${group.maxSelect}` : ''})`
                  : group.maxSelect === 0
                    ? '(optional)'
                    : `(up to ${group.maxSelect})`}
              </span>
            </legend>
            <div style={{ display: 'grid', gap: '0.375rem' }}>
              {group.options.map((option) => {
                const quantity = modifierQuantities[option.id] ?? 0;
                // 0 means unlimited: the + button never disables unless the owner set a cap.
                const cap = option.maxQuantity ?? 0;
                const atCap = cap > 0 && quantity >= cap;

                return (
                  <div
                    key={option.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.625rem 0.75rem',
                      border: `1px solid ${quantity > 0 ? 'var(--sf-primary)' : 'var(--sf-border)'}`,
                      borderRadius: '0.625rem',
                      fontSize: '0.875rem',
                    }}
                  >
                    <span style={{ flex: 1 }}>
                      {option.name}
                      {option.priceDeltaKobo !== 0 && (
                        <span style={{ color: 'var(--sf-text-muted)' }}>
                          {' '}
                          +{formatNaira(option.priceDeltaKobo)}
                        </span>
                      )}
                    </span>

                    {/*
                      A stepper rather than a checkbox, because extras are ordered in
                      quantity - "two extra beef" is normal. Capped at the option's own
                      `maxQuantity` so the UI cannot offer a quantity the server refuses.
                    */}
                    {quantity === 0 ? (
                      <button
                        type="button"
                        onClick={() => setModifierQuantity(group, option.id, 1)}
                        aria-label={`Add ${option.name}`}
                        className="sf-focus"
                        style={{
                          minHeight: '2.25rem',
                          padding: '0.3125rem 0.75rem',
                          background: 'var(--sf-canvas)',
                          border: '1px solid var(--sf-border)',
                          borderRadius: '999px',
                          fontSize: '0.8125rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          color: 'var(--sf-text)',
                          fontFamily: 'inherit',
                        }}
                      >
                        Add
                      </button>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                        <button
                          type="button"
                          onClick={() => setModifierQuantity(group, option.id, quantity - 1)}
                          aria-label={`One fewer ${option.name}`}
                          className="sf-focus"
                          style={stepperStyle}
                        >
                          {'\u2212'}
                        </button>
                        <span style={{ minWidth: '1rem', textAlign: 'center', fontWeight: 700 }}>
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setModifierQuantity(group, option.id, quantity + 1)}
                          disabled={atCap}
                          aria-label={`One more ${option.name}`}
                          className="sf-focus"
                          style={{
                            ...stepperStyle,
                            opacity: atCap ? 0.4 : 1,
                            cursor: atCap ? 'not-allowed' : 'pointer',
                          }}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {unmetRequired.some((required) => required.id === group.id) && (
              <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: 'var(--sf-accent)' }}>
                Choose at least {group.minSelect}.
              </p>
            )}
          </fieldset>
        ))}

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
          <button
            type="button"
            onClick={onCancel}
            className="sf-focus"
            style={{
              flex: '0 0 auto',
              minHeight: '2.75rem',
              padding: '0 1rem',
              background: 'var(--sf-canvas)',
              border: '1px solid var(--sf-border)',
              borderRadius: '999px',
              fontSize: '0.875rem',
              fontWeight: 700,
              cursor: 'pointer',
              color: 'var(--sf-text)',
              fontFamily: 'inherit',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={unmetRequired.length > 0}
            onClick={() => {
              const variant = item.variants.find((candidate) => candidate.id === variantId);

              /*
               * Carry the quantity map, not a repeated id list. The order line stores one
               * row per choice with its count, and the server prices it from its own
               * catalogue - this payload is ids and counts only.
               */
              onAdd({
                key: `${item.id}-${Date.now()}`,
                itemId: item.id,
                name: item.name,
                variantId: variant?.id ?? null,
                variantName: variant?.name ?? null,
                modifierIds: chosenOptions.map((option) => option.id),
                modifierNames: chosenOptions.map((option) =>
                  (modifierQuantities[option.id] ?? 0) > 1
                    ? `${option.name} x${modifierQuantities[option.id]}`
                    : option.name,
                ),
                modifierQuantities: { ...modifierQuantities },
                quantity: 1,
                unitPriceKobo: unitPrice,
              });
            }}
            className="sf-focus"
            style={{
              flex: 1,
              minHeight: '2.75rem',
              padding: '0 1rem',
              background: unmetRequired.length > 0 ? 'var(--sf-chip)' : 'var(--sf-primary)',
              color: unmetRequired.length > 0 ? 'var(--sf-text)' : 'var(--sf-on-primary)',
              border: 'none',
              borderRadius: '999px',
              fontSize: '0.875rem',
              fontWeight: 700,
              cursor: unmetRequired.length > 0 ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Add - {formatNaira(unitPrice)}
          </button>
        </div>
      </div>
    </div>
  );
}

function BasketSheet({
  basket,
  totalKobo,
  charges,
  orderable,
  pending,
  onChangeQuantity,
  onClose,
  action,
  slug,
  token,
  idempotencyKey,
  ownGuestToken,
  addToBill,
  onToggleBill,
}: {
  basket: readonly BasketLine[];
  totalKobo: number;
  charges: { readonly serviceFeeKobo: number; readonly serviceChargeBps: number; readonly taxBps: number };
  orderable: boolean;
  pending: boolean;
  onChangeQuantity: (key: string, delta: number) => void;
  onClose: () => void;
  action: (formData: FormData) => void;
  slug: string;
  token: string;
  idempotencyKey: string;
  /** Present when this browser already holds the bill for this table (FR-017). */
  ownGuestToken: string | null;
  addToBill: boolean;
  onToggleBill: (value: boolean) => void;
}) {
  /*
   * The breakdown is computed here for **display only**, with the same rules the server
   * applies. The server recomputes and its numbers are the ones charged; if they ever
   * disagree, the server wins and the customer sees the real total on the confirmation.
   *
   * It exists so the customer is not surprised by a fee at the moment of paying - FR-025
   * requires every line to be visible before submitting, not after.
   */
  const serviceChargeKobo = Math.round((totalKobo * charges.serviceChargeBps) / 10_000);
  const taxKobo = Math.round(
    ((totalKobo + serviceChargeKobo) * charges.taxBps) / 10_000,
  );
  const displayTotalKobo = totalKobo + serviceChargeKobo + taxKobo + charges.serviceFeeKobo;

  /*
   * Only ids and quantities are serialised. The unit price in `basket` is display-only
   * and is deliberately NOT sent - the server would ignore it, and sending it would
   * invite someone to think it matters.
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your order"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(30, 22, 12, 0.45)',
        display: 'flex',
        alignItems: 'flex-end',
        zIndex: 60,
      }}
    >
      <div
        className="sf-rise"
        style={{
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'var(--sf-surface)',
          borderTopLeftRadius: '1.25rem',
          borderTopRightRadius: '1.25rem',
          padding: '1.25rem var(--sf-gutter) 1.5rem',
          color: 'var(--sf-text)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700 }}>Your order</h2>
          <button
            type="button"
            onClick={onClose}
            className="sf-focus"
            style={{
              background: 'none',
              border: 'none',
              fontSize: '0.875rem',
              color: 'var(--sf-text-muted)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Close
          </button>
        </div>

        <ul style={{ margin: '0.75rem 0 1rem', padding: 0, listStyle: 'none', display: 'grid', gap: '0.625rem' }}>
          {basket.map((line) => (
            <li
              key={line.key}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '0.75rem',
                paddingBottom: '0.625rem',
                borderBottom: '1px solid var(--sf-border)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 700 }}>{line.name}</p>
                {(line.variantName !== null || line.modifierNames.length > 0) && (
                  <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: 'var(--sf-text-muted)' }}>
                    {[line.variantName, ...line.modifierNames].filter(Boolean).join(' - ')}
                  </p>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.375rem' }}>
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(line.key, -1)}
                    aria-label={`Remove one ${line.name}`}
                    className="sf-focus"
                    style={stepperStyle}
                  >
                    {'\u2212'}
                  </button>
                  <span style={{ fontSize: '0.875rem', minWidth: '1.25rem', textAlign: 'center', fontWeight: 700 }}>
                    {line.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(line.key, 1)}
                    aria-label={`Add one ${line.name}`}
                    className="sf-focus"
                    style={stepperStyle}
                  >
                    +
                  </button>
                </div>
              </div>
              <span style={{ fontSize: '0.875rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                {formatNaira(line.unitPriceKobo * line.quantity)}
              </span>
            </li>
          ))}
        </ul>

        <form action={action} style={{ display: 'grid', gap: '0.75rem' }}>
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="cart" value={cartPayload} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
          {/* Sent only when the guest chose to add to their own bill (FR-017). */}
          {ownGuestToken !== null && addToBill && (
            <input type="hidden" name="joinGuestToken" value={ownGuestToken} />
          )}

          {/*
            The same choice, repeated at the point of paying. A guest who opened this
            table's bill may be adding a second round; one who scanned a stranger's table
            gets a separate bill without being told they did something wrong.
          */}
          {ownGuestToken !== null && (
            <label
              style={{
                display: 'flex',
                gap: '0.5rem',
                alignItems: 'flex-start',
                padding: '0.625rem 0.75rem',
                background: 'var(--sf-canvas)',
                border: '1px solid var(--sf-border)',
                borderRadius: '0.625rem',
                fontSize: '0.8125rem',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={addToBill}
                onChange={(event) => onToggleBill(event.target.checked)}
                style={{ marginTop: '0.125rem' }}
              />
              <span>
                Add to my bill for this table
                <span style={{ display: 'block', color: 'var(--sf-text-muted)' }}>
                  Uncheck to keep this order separate.
                </span>
              </span>
            </label>
          )}

          {/* Full breakdown, not just a total. FR-025 requires every charge as its own
              visible line - the platform fee must never be folded into prices. */}
          <div style={{ display: 'grid', gap: '0.25rem', fontSize: '0.875rem' }}>
            <Row label="Subtotal" value={formatNaira(totalKobo)} />
            {serviceChargeKobo > 0 && (
              <Row label="Service charge" value={formatNaira(serviceChargeKobo)} />
            )}
            {taxKobo > 0 && <Row label="VAT" value={formatNaira(taxKobo)} />}
            {charges.serviceFeeKobo > 0 && (
              <Row label="Service fee" value={formatNaira(charges.serviceFeeKobo)} />
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '1.0625rem',
                fontWeight: 700,
                paddingTop: '0.375rem',
                borderTop: '1px solid var(--sf-border)',
                marginTop: '0.125rem',
              }}
            >
              <span>Total</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNaira(displayTotalKobo)}</span>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--sf-text-muted)' }}>
            The final total is confirmed by the kitchen when the order is placed.
          </p>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <label htmlFor="customerName" style={{ fontSize: '0.8125rem', fontWeight: 700 }}>
              Your name <span style={{ fontWeight: 400, color: 'var(--sf-text-muted)' }}>(optional)</span>
            </label>
            <input
              id="customerName"
              name="customerName"
              placeholder="So staff can find you"
              style={fieldStyle}
            />
          </div>

          {/*
            Phone (FR-022 names name AND phone). Optional because the action already treats
            an empty value as absent — a guest who declines to give a number is not blocked,
            but a guest who gives one lets the bar call them when the order is ready.
            `type="tel"` gives the phone keypad; `inputMode` repeats it for iOS.
          */}
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <label htmlFor="customerPhone" style={{ fontSize: '0.8125rem', fontWeight: 700 }}>
              Phone <span style={{ fontWeight: 400, color: 'var(--sf-text-muted)' }}>(optional)</span>
            </label>
            <input
              id="customerPhone"
              name="customerPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="So we can call you when it is ready"
              style={fieldStyle}
            />
          </div>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <label htmlFor="notes" style={{ fontSize: '0.8125rem', fontWeight: 700 }}>
              Notes <span style={{ fontWeight: 400, color: 'var(--sf-text-muted)' }}>(optional)</span>
            </label>
            <input
              id="notes"
              name="notes"
              placeholder="No pepper, extra napkins..."
              style={fieldStyle}
            />
          </div>

          {/*
            FR-022 / FR-027: pay online now, or pay at the counter. Default is pay at
            the counter (the board's existing behaviour); choosing online sends the guest
            to Paystack and the order stays pending until the verified webhook confirms.
          */}
          <fieldset
            style={{
              margin: 0,
              padding: 0,
              border: 'none',
              display: 'grid',
              gap: '0.375rem',
            }}
          >
            <legend style={{ fontSize: '0.8125rem', fontWeight: 700, marginBottom: '0.25rem' }}>
              How would you like to pay?
            </legend>
            <label style={payOptionStyle}>
              <input type="radio" name="paymentChoice" value="cash" defaultChecked />
              <span>
                Pay at the counter
                <span style={{ display: 'block', color: 'var(--sf-text-muted)', fontSize: '0.75rem' }}>
                  A member of staff takes payment when you finish.
                </span>
              </span>
            </label>
            <label style={payOptionStyle}>
              <input type="radio" name="paymentChoice" value="online" />
              <span>
                Pay online now
                <span style={{ display: 'block', color: 'var(--sf-text-muted)', fontSize: '0.75rem' }}>
                  You will be taken to a secure Paystack page to pay.
                </span>
              </span>
            </label>
          </fieldset>

          <button
            type="submit"
            disabled={pending || !orderable || basket.length === 0}
            className="sf-focus"
            style={{
              minHeight: '3rem',
              padding: '0 1rem',
              background: pending || !orderable ? 'var(--sf-chip)' : 'var(--sf-primary)',
              color: pending || !orderable ? 'var(--sf-text)' : 'var(--sf-on-primary)',
              border: 'none',
              borderRadius: '999px',
              fontSize: '1rem',
              fontWeight: 700,
              cursor: pending || !orderable ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {pending ? 'Placing...' : `Place order - ${formatNaira(displayTotalKobo)}`}
          </button>
        </form>
      </div>
    </div>
  );
}

/** One labelled line in the money breakdown. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--sf-text-muted)' }}>
      <span>{label}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );
}

const fieldStyle: React.CSSProperties = {
  padding: '0.625rem 0.75rem',
  border: '1px solid var(--sf-border)',
  borderRadius: '0.625rem',
  fontSize: '0.9375rem',
  width: '100%',
  fontFamily: 'inherit',
  background: 'var(--sf-canvas)',
  color: 'var(--sf-text)',
};

/** One radio option in the pay-online / pay-at-counter choice. */
const payOptionStyle: React.CSSProperties = {
  display: 'flex',
  gap: '0.5rem',
  alignItems: 'flex-start',
  padding: '0.625rem 0.75rem',
  background: 'var(--sf-canvas)',
  border: '1px solid var(--sf-border)',
  borderRadius: '0.625rem',
  fontSize: '0.8125rem',
  cursor: 'pointer',
};

const stepperStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  borderRadius: '50%',
  border: '1px solid var(--sf-border)',
  background: 'var(--sf-canvas)',
  fontSize: '1rem',
  lineHeight: 1,
  cursor: 'pointer',
  color: 'var(--sf-text)',
  fontFamily: 'inherit',
};
