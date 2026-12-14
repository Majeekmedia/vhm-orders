'use client';

/**
 * The customer ordering experience.
 *
 * ## Design decisions, and why
 *
 *   - **Phone-first, one column.** This is used standing up, at a table, often on a
 *     cheap Android. Everything is a single tappable column; nothing needs a hover.
 *   - **The basket is always visible.** A floating bar shows the count and total, so a
 *     guest never has to scroll back to remember what they picked.
 *   - **Prices shown are for reassurance only.** The server recomputes at checkout and
 *     its total is the one charged. If they ever disagree, the server is right — that is
 *     deliberate, not a bug.
 *   - **Unavailable items stay visible but cannot be added.** Hiding them entirely makes
 *     a guest think the menu is broken; showing "Sold out" answers the question.
 */

import { useActionState, useEffect, useMemo, useState } from 'react';
import { formatNaira } from '@/lib/money';
import { buildStorefrontTheme, themeToCssVars } from '@/lib/storefront-theme';
import { placeOrderAction, initialCheckoutState } from './actions';
import { Hero } from './hero';
import { FeaturedRow } from './featured-row';
import type { FeaturedItemView } from './featured-row.types';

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

interface MenuCategory {
  readonly id: string;
  readonly name: string;
  readonly items: readonly MenuItem[];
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
     * Carries no token — see `lib/sessions.ts` for why joining needs proof of possession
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

/** One configured line. Holds ids only — never a price that will be trusted. */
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

export function CustomerOrder({ slug, token, menu }: CustomerOrderProps) {
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [configuring, setConfiguring] = useState<MenuItem | null>(null);
  const [showBasket, setShowBasket] = useState(false);
  /**
   * The token for the bill this browser opened, remembered per QR sticky.
   *
   * Proof of possession is what lets a guest add a second round to their own bill (FR-017).
   * It lives in `sessionStorage`, not a cookie, because it should die with the tab: a
   * shared phone at the table must not leave the next guest holding someone's bill.
   */
  const [ownGuestToken, setOwnGuestToken] = useState<string | null>(null);
  /* Default to adding to your own bill — a guest ordering a second round almost always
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

  /** Flatten every dish once, so the featured row and the tabs share one list. */
  const allItems = useMemo(
    () => menu.categories.flatMap((category) => category.items),
    [menu.categories],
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

  function changeQuantity(key: string, delta: number) {
    setBasket((previous) =>
      previous
        .map((line) =>
          line.key === key ? { ...line, quantity: line.quantity + delta } : line,
        )
        .filter((line) => line.quantity > 0),
    );
  }

  // ── Confirmation ───────────────────────────────────────────────────────
  if (state.status === 'placed') {
    return (
      <main style={pageStyle}>
        <div
          style={{
            maxWidth: '32rem',
            margin: '0 auto',
            padding: '2rem 1.25rem',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: '#dcfce7',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 1rem',
              fontSize: '1.75rem',
            }}
            aria-hidden="true"
          >
            ✓
          </div>
          <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.375rem', color: '#0f172a' }}>
            Order sent
          </h1>
          <p style={{ margin: '0 0 1rem', fontSize: '0.9375rem', color: '#475569' }}>
            {state.message}
          </p>
          <p
            style={{
              margin: '0 0 0.5rem',
              padding: '1rem',
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: 10,
              fontSize: '0.9375rem',
            }}
          >
            <span style={{ display: 'block', fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Your reference
            </span>
            <strong style={{ fontSize: '1.25rem', fontFamily: 'ui-monospace, monospace' }}>
              {state.reference}
            </strong>
            {state.totalFormatted !== null && (
              <span style={{ display: 'block', marginTop: '0.25rem', color: '#475569' }}>
                Total {state.totalFormatted}
              </span>
            )}
          </p>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: '#64748b' }}>
            Quote this reference if you need to ask a member of staff about your order.
          </p>
          {/*
            A full reload rather than router state, because the confirmation replaced the
            menu. Reloading picks up the bill this browser now holds, so a second round is
            offered as "add to my bill" (FR-017) instead of opening a second one.
          */}
          <a
            href={`/${slug}/t/${token}`}
            style={{
              display: 'inline-block',
              marginTop: '1.25rem',
              padding: '0.75rem 1.25rem',
              border: '1px solid #cbd5e1',
              borderRadius: 10,
              color: '#0f172a',
              textDecoration: 'none',
              fontSize: '0.9375rem',
              fontWeight: 600,
            }}
          >
            Order something else
          </a>
        </div>
      </main>
    );
  }

  // Menu
  return (
    <main
      style={{
        ...pageStyle,
        ...themeToCssVars(theme),
        background: 'var(--sf-canvas)',
        color: 'var(--sf-text)',
        fontFamily: 'var(--font-body), system-ui, sans-serif',
      }}
    >
      <Hero
        businessName={menu.businessName}
        tagline={menu.tagline}
        servicePointLabel={menu.servicePointLabel}
        slides={theme.heroImages.map((url) => ({ url, alt: '' }))}
      />

      {!menu.orderable && (
        <div
          role="status"
          style={{
            margin: '1rem 1.25rem 0',
            padding: '0.875rem 1rem',
            background: 'var(--sf-tint)',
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
            margin: '1rem 1.25rem 0',
            padding: '0.875rem 1rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '0.75rem',
            fontSize: '0.875rem',
            color: '#991b1b',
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
            margin: '1rem 1.25rem 0',
            padding: '0.875rem 1rem',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            fontSize: '0.875rem',
          }}
        >
          <p style={{ margin: '0 0 0.375rem', fontWeight: 600, color: '#0f172a' }}>
            There is an open bill on this table
          </p>
          <p style={{ margin: '0 0 0.75rem', color: '#475569' }}>
            {menu.joinableBill.openedBy} ordered {menu.joinableBill.itemCount}{' '}
            {menu.joinableBill.itemCount === 1 ? 'item' : 'items'} ·{' '}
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
                  <strong style={{ display: 'block', fontWeight: 600 }}>
                    Add to my bill
                  </strong>
                  <span style={{ color: '#64748b' }}>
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
                  <strong style={{ display: 'block', fontWeight: 600 }}>
                    Order separately
                  </strong>
                  <span style={{ color: '#64748b' }}>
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
            <p style={{ margin: 0, color: '#64748b' }}>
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
            if (item.variants.length > 0 || item.modifierGroups.length > 0) {
              setConfiguring(item);
            } else if (item.priceKobo !== null) {
              addLine({
                key: `${item.id}-${Date.now()}`,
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
          }}
        />
      )}

      {menu.categories.length === 0 && (
        <p style={{ padding: '2rem 1.25rem', fontSize: '0.9375rem', color: 'var(--sf-text-muted)', textAlign: 'center' }}>
          This menu has no items available at the moment.
        </p>
      )}

      <div style={{ padding: '1rem 1.25rem 7rem' }}>
        {menu.categories.map((category) => (
          <section key={category.id} style={{ marginBottom: '1.75rem' }}>
            <h2
              style={{
                margin: '0 0 0.75rem',
                fontFamily: 'var(--font-display), Georgia, serif',
                fontSize: '1.375rem',
                fontWeight: 700,
                color: 'var(--sf-text)',
              }}
            >
              {category.name}
            </h2>

            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.625rem' }}>
              {category.items.map((item) => {
                const unavailable = item.priceKobo === null;

                return (
                  <li
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '0.875rem',
                      padding: '0.75rem',
                      background: 'var(--sf-surface)',
                      border: '1px solid var(--sf-border)',
                      borderRadius: '1rem',
                      opacity: unavailable ? 0.6 : 1,
                    }}
                  >
                    {/*
                      A real photo when the business set one, otherwise a tinted monogram
                      tile. An empty rectangle would look like a broken image.
                    */}
                    <div
                      aria-hidden="true"
                      style={{
                        flex: '0 0 auto',
                        width: '4.5rem',
                        height: '4.5rem',
                        borderRadius: '0.75rem',
                        overflow: 'hidden',
                        background: 'var(--sf-tint)',
                      }}
                    >
                      {item.imageUrl !== null ? (
                        <img
                          src={item.imageUrl}
                          alt=""
                          width={144}
                          height={144}
                          loading="lazy"
                          decoding="async"
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                      ) : (
                        <span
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

                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600, color: 'var(--sf-text)' }}>
                        {item.name}
                      </p>
                      {item.tags.length > 0 && (
                        <p
                          style={{
                            margin: '0.25rem 0 0',
                            fontSize: '0.625rem',
                            fontWeight: 700,
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            color: 'var(--sf-accent)',
                          }}
                        >
                          {item.tags.join(' / ')}
                        </p>
                      )}
                      {item.description !== '' && (
                        <p style={{ margin: '0.1875rem 0 0', fontSize: '0.8125rem', color: 'var(--sf-text-muted)', lineHeight: 1.4 }}>
                          {item.description}
                        </p>
                      )}
                      <p
                        style={{
                          margin: '0.4375rem 0 0',
                          fontSize: '0.9375rem',
                          fontWeight: 700,
                          color: 'var(--sf-accent)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {unavailable
                          ? UNAVAILABLE_COPY[item.unavailableReason ?? ''] ?? 'Unavailable'
                          : formatNaira(item.priceKobo!)}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={unavailable || !menu.orderable}
                      onClick={() => {
                        if (item.variants.length > 0 || item.modifierGroups.length > 0) {
                          setConfiguring(item);
                        } else {
                          addLine({
                            key: `${item.id}-${Date.now()}`,
                            itemId: item.id,
                            name: item.name,
                            variantId: null,
                            variantName: null,
                            modifierIds: [],
                            modifierNames: [],
                            modifierQuantities: {},
                            quantity: 1,
                            unitPriceKobo: item.priceKobo ?? 0,
                          });
                        }
                      }}
                      style={{
                        flexShrink: 0,
                        padding: '0.5rem 0.875rem',
                        background: unavailable || !menu.orderable ? '#e2e8f0' : menu.primaryColor,
                        color: unavailable || !menu.orderable ? '#94a3b8' : '#fff',
                        border: 'none',
                        borderRadius: 8,
                        fontSize: '0.875rem',
                        fontWeight: 600,
                        cursor: unavailable || !menu.orderable ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Add
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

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
            padding: '0.75rem 1.25rem',
            background: '#fff',
            borderTop: '1px solid #e2e8f0',
            boxShadow: '0 -4px 12px rgba(15, 23, 42, 0.06)',
          }}
        >
          <button
            type="button"
            onClick={() => setShowBasket(true)}
            style={{
              width: '100%',
              padding: '0.875rem 1rem',
              background: menu.primaryColor,
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              fontSize: '0.9375rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>
              {itemCount} {itemCount === 1 ? 'item' : 'items'}
            </span>
            <span>{formatNaira(totalKobo)} · Review</span>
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
   * Chosen extras as id → quantity.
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
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'flex-end',
        zIndex: 50,
      }}
    >
      <div
        style={{
          width: '100%',
          maxHeight: '85vh',
          overflowY: 'auto',
          background: '#fff',
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          padding: '1.25rem',
        }}
      >
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.0625rem' }}>{item.name}</h2>
        <p style={{ margin: '0 0 1rem', fontSize: '0.8125rem', color: '#64748b' }}>
          Choose your options
        </p>

        {item.variants.length > 0 && (
          <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1rem' }}>
            <legend style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.375rem' }}>
              Size <span style={{ color: '#dc2626' }}>(required)</span>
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
                    border: `1px solid ${variantId === variant.id ? '#2563eb' : '#e2e8f0'}`,
                    borderRadius: 8,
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
                    <span style={{ color: '#475569' }}>
                      {variant.priceDeltaKobo > 0 ? '+' : '−'}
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
            <legend style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.375rem' }}>
              {group.name}{' '}
              <span style={{ fontWeight: 400, color: '#64748b', fontSize: '0.75rem' }}>
                {group.isRequired
                  ? `(choose ${group.minSelect}${group.maxSelect > group.minSelect ? `–${group.maxSelect}` : ''})`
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
                      border: `1px solid ${quantity > 0 ? '#2563eb' : '#e2e8f0'}`,
                      borderRadius: 8,
                      fontSize: '0.875rem',
                    }}
                  >
                    <span style={{ flex: 1 }}>
                      {option.name}
                      {option.priceDeltaKobo !== 0 && (
                        <span style={{ color: '#475569' }}>
                          {' '}
                          +{formatNaira(option.priceDeltaKobo)}
                        </span>
                      )}
                    </span>

                    {/*
                      A stepper rather than a checkbox, because extras are ordered in
                      quantity — "two extra beef" is normal. Capped at the option's own
                      `maxQuantity` so the UI cannot offer a quantity the server refuses.
                    */}
                    {quantity === 0 ? (
                      <button
                        type="button"
                        onClick={() => setModifierQuantity(group, option.id, 1)}
                        aria-label={`Add ${option.name}`}
                        style={{
                          padding: '0.3125rem 0.75rem',
                          background: '#fff',
                          border: '1px solid #cbd5e1',
                          borderRadius: 6,
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          color: '#0f172a',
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
                          style={stepperStyle}
                        >
                          −
                        </button>
                        <span style={{ minWidth: '1rem', textAlign: 'center', fontWeight: 600 }}>
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setModifierQuantity(group, option.id, quantity + 1)}
                          disabled={atCap}
                          aria-label={`One more ${option.name}`}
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
              <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: '#b45309' }}>
                Choose at least {group.minSelect}.
              </p>
            )}
          </fieldset>
        ))}

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              flex: '0 0 auto',
              padding: '0.75rem 1rem',
              background: '#fff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: 'pointer',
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
               * catalogue — this payload is ids and counts only.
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
                    ? `${option.name} ×${modifierQuantities[option.id]}`
                    : option.name,
                ),
                modifierQuantities: { ...modifierQuantities },
                quantity: 1,
                unitPriceKobo: unitPrice,
              });
            }}
            style={{
              flex: 1,
              padding: '0.75rem 1rem',
              background: unmetRequired.length > 0 ? '#94a3b8' : '#0f172a',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: unmetRequired.length > 0 ? 'not-allowed' : 'pointer',
            }}
          >
            Add · {formatNaira(unitPrice)}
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
   * It exists so the customer is not surprised by a fee at the moment of paying — FR-025
   * requires every line to be visible before submitting, not after.
   */
  const serviceChargeKobo = Math.round((totalKobo * charges.serviceChargeBps) / 10_000);
  const taxKobo = Math.round(
    ((totalKobo + serviceChargeKobo) * charges.taxBps) / 10_000,
  );
  const displayTotalKobo = totalKobo + serviceChargeKobo + taxKobo + charges.serviceFeeKobo;

  /*
   * Only ids and quantities are serialised. The unit price in `basket` is display-only
   * and is deliberately NOT sent — the server would ignore it, and sending it would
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
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'flex-end',
        zIndex: 60,
      }}
    >
      <div
        style={{
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#fff',
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          padding: '1.25rem 1.25rem 1.5rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 style={{ margin: 0, fontSize: '1.0625rem' }}>Your order</h2>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: '0.875rem', color: '#64748b', cursor: 'pointer' }}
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
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600 }}>{line.name}</p>
                {(line.variantName !== null || line.modifierNames.length > 0) && (
                  <p style={{ margin: '0.0625rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                    {[line.variantName, ...line.modifierNames].filter(Boolean).join(' · ')}
                  </p>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.375rem' }}>
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(line.key, -1)}
                    aria-label={`Remove one ${line.name}`}
                    style={stepperStyle}
                  >
                    −
                  </button>
                  <span style={{ fontSize: '0.875rem', minWidth: '1.25rem', textAlign: 'center' }}>
                    {line.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(line.key, 1)}
                    aria-label={`Add one ${line.name}`}
                    style={stepperStyle}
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
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 8,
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
                <span style={{ display: 'block', color: '#64748b' }}>
                  Uncheck to keep this order separate.
                </span>
              </span>
            </label>
          )}

          {/* Full breakdown, not just a total. FR-025 requires every charge as its own
              visible line — the platform fee must never be folded into prices. */}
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
                borderTop: '1px solid #e2e8f0',
                marginTop: '0.125rem',
              }}
            >
              <span>Total</span>
              <span>{formatNaira(displayTotalKobo)}</span>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: '0.75rem', color: '#94a3b8' }}>
            The final total is confirmed by the kitchen when the order is placed.
          </p>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <label htmlFor="customerName" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
              Your name <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span>
            </label>
            <input
              id="customerName"
              name="customerName"
              placeholder="So staff can find you"
              style={fieldStyle}
            />
          </div>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <label htmlFor="notes" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
              Notes <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span>
            </label>
            <input
              id="notes"
              name="notes"
              placeholder="No pepper, extra napkins…"
              style={fieldStyle}
            />
          </div>

          <button
            type="submit"
            disabled={pending || !orderable || basket.length === 0}
            style={{
              padding: '0.875rem 1rem',
              background: pending || !orderable ? '#94a3b8' : '#0f172a',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              fontSize: '1rem',
              fontWeight: 600,
              cursor: pending || !orderable ? 'not-allowed' : 'pointer',
            }}
          >
            {pending ? 'Placing…' : `Place order · ${formatNaira(displayTotalKobo)}`}
          </button>
        </form>
      </div>
    </div>
  );
}

/** One labelled line in the money breakdown. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  margin: 0,
  background: '#f8fafc',
  fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  color: '#0f172a',
};

const fieldStyle: React.CSSProperties = {
  padding: '0.625rem 0.75rem',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  fontSize: '0.9375rem',
  width: '100%',
  fontFamily: 'inherit',
};

const stepperStyle: React.CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  background: '#fff',
  fontSize: '1rem',
  lineHeight: 1,
  cursor: 'pointer',
  color: '#0f172a',
};
