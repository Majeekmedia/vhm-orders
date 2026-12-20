/**
 * The customer surface's icon set: inline SVG, no icon font.
 *
 * ## Why inline and not a font or a library
 *
 * design.md rejects an icon font: it blocks first paint and adds a request. A library
 * would ship hundreds of glyphs to render four buttons. These are the standard
 * 24-by-24 stroke icons, drawn `currentColor` so one token colours them all, and they
 * cost nothing but the path data.
 *
 * Every icon is decorative (`aria-hidden`): the label beside it is the accessible name.
 * An icon with no label would need its own `role="img"` and `<title>` - none here do.
 */

import type { ReactNode } from 'react';

interface IconProps {
  /**
   * Rendered size in px. Defaults to the 20px used in the quick-link buttons.
   *
   * `| undefined` is explicit because `exactOptionalPropertyTypes` is on: an icon that
   * forwards its own optional size to `<Svg size={size}>` passes `number | undefined`,
   * which is not the same as "absent" under that flag.
   */
  readonly size?: number | undefined;
}

function Svg({ size = 20, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Fork and knife. The "order food" affordance. */
export function IconCutlery({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M4 3v7a2 2 0 0 0 4 0V3" />
      <path d="M6 10v11" />
      <path d="M17 3c-1.5 1.5-2 3.5-2 5.5 0 1.5.7 2.5 2 2.5v10" />
      <path d="M17 3c1.5 1.5 2 3.5 2 5.5 0 1.5-.7 2.5-2 2.5" />
    </Svg>
  );
}

/** A calendar. Bookings - used on the venues that take reservations. */
export function IconCalendar({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18" />
      <path d="M8 3v4M16 3v4" />
    </Svg>
  );
}

/** A price tag. Offers and featured dishes. */
export function IconTag({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </Svg>
  );
}

/** A map pin. Where the place is / which table. */
export function IconPin({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </Svg>
  );
}

/** A chevron. Used on the "explore" pill and the back control. */
export function IconChevronRight({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m9 6 6 6-6 6" />
    </Svg>
  );
}

export function IconChevronLeft({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m15 6-6 6 6 6" />
    </Svg>
  );
}

/** A plus. Add to basket on a menu card. */
export function IconPlus({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** A minus. Quantity stepper. */
export function IconMinus({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5 12h14" />
    </Svg>
  );
}

/** A heart. Save a dish. */
export function IconHeart({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 20s-7-4.35-7-9.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7 3.5C19 15.65 12 20 12 20Z" />
    </Svg>
  );
}

/** A shopping bag. The basket / order review. */
export function IconBag({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 7h12l1 13H5L6 7Z" />
      <path d="M9 7V5a3 3 0 0 1 6 0v2" />
    </Svg>
  );
}

/** A glass. The bar venue quick-action icon. */
export function IconGlass({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5 4h14l-1.5 7.5a5 5 0 0 1-9.6 0Z" />
      <path d="M12 16v4" />
      <path d="M8.5 20h7" />
    </Svg>
  );
}

/** A bed. The hotel venue quick-action icon. */
export function IconBed({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3 18v-7" />
      <path d="M3 14h18v4" />
      <path d="M21 14v-2a2 2 0 0 0-2-2H9" />
      <circle cx="6" cy="10" r="1.5" />
    </Svg>
  );
}

/** A ball. The court / sport venue quick-action icon. */
export function IconBall({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.5 9c4 1.5 6.5 4.5 7.5 8.5" />
      <path d="M20.5 9c-4 1.5-6.5 4.5-7.5 8.5" />
    </Svg>
  );
}

/** A fork and knife with a smaller footprint - the "menu" affordance. */
export function IconMenuBook({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z" />
      <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5Z" />
    </Svg>
  );
}

/** A list - rows with a bullet. The list view toggle. */
export function IconList({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 6h12M8 12h12M8 18h12" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" />
    </Svg>
  );
}

/** A 2x2 grid - the grid view toggle. */
export function IconGrid({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </Svg>
  );
}

/** A single large framed photo - the gallery view toggle (FR-008). */
export function IconGallery({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M4 17l4.5-4.5 3.5 3.5 2.5-2.5L20 17" />
    </Svg>
  );
}
