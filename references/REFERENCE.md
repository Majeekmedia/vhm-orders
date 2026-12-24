# Visual reference: the three-screen customer flow

> **Read this instead of the image.** `references/reference1.jpg` is a 1200x1435
> mockup showing three phone screens. Several agent models cannot view images, so
> every value in this file was **measured** from that file with
> `_extract/tools/palette.py` (not eyeballed) and is the source of truth for the
> storefront's visual direction. The live rendering of this spec is at
> **`/t/reference`** (dev only, `noindex`).

## 1. What the three screens are

Left to right in the image. In our platform:

| # | Reference title | Our route | What the guest is doing |
|---|---|---|---|
| 1 | "Savor" | `/<slug>` (e.g. `/zema`) | Landing. Deciding whether this place is worth it. |
| 2 | "Grilled Salmon" | *(new)* the dish detail sheet | Looking at ONE dish and adding it. |
| 3 | "Our Menu" | `/<slug>/t/<token>` (after scanning the QR) | Browsing and ordering from the table. |

Note the order in the image is **not** the navigation order. A guest goes
1 -> (pick a venue) -> 3 (menu) -> tap a dish -> 2 (detail) -> add to order.
The detail screen opens **from** the menu, as a bottom sheet over it.

## 2. Canvas and geometry

Measured in image pixels. The screens are drawn at roughly **320 x 635**, an
aspect of **1 : 1.98** (a modern phone). Treat 1 image px ~= 1 CSS px at a
375-wide viewport and scale by `375 / 320 = 1.17` if you need exact parity.

| Property | Measured | Token |
|---|---|---|
| Phone screen | 320w x 635h | - |
| Phone corner radius | ~30px | `--ref-radius-phone` |
| Card corner radius | ~16px | `--ref-radius-card` |
| Pill / button radius | fully rounded | `--ref-radius-pill` |
| Side padding inside a screen | ~16px | `--ref-pad-x` |
| Photo hero, landing | top 0 -> 60% of height | - |
| Photo hero, menu | top 0 -> 32% of height | - |
| Landing bottom sheet | 60% -> 100% | - |
| Product photo card | full width, 0 -> 47% of height, inset 0 | - |

## 3. Palette (measured, text pixels excluded)

| Role | Hex | Where it appears in the reference |
|---|---|---|
| **Cream page** | `#f8f3eb` | Background of all three screens |
| **Cream sheet** | `#f7f2e8` | Landing + menu bottom sheets (barely warmer) |
| **Olive** (primary) | `#3c3e1a` | Primary buttons, active filter chip, icon circles |
| **Orange** (hot CTA) | `#d35b34` | Exactly one: "Explore Menu" |
| **Dark ink** | `#1e160c` | Photo scrims, display text on photos |
| **Card body** | `#41382e` | Dark plate under the product photo |
| **Inactive chip** | `#e4dfd2` | Un-selected filter chips |
| Backdrop (not UI) | `#5d412c` | The brown behind the phones - never use in the app |

Contrast checks (WCAG):

- Cream `#f8f3eb` on olive `#3c3e1a`: **10.0:1** - passes AAA.
- Cream on orange `#d35b34`: **3.6:1** - passes AA for large text only. Use
  orange only for large button labels (>= 18.66px bold), never body text.
- Dark ink `#1e160c` on cream: **16.2:1** - passes AAA.
- Dark ink on inactive chip `#e4dfd2`: **13.4:1** - passes AAA.

(Ratios computed with the WCAG formula in `_extract/tools/palette.py`'s
companion check; `lib/storefront-theme.ts#contrastRatio` is the same formula.)

### How this maps onto the white-label theme engine

The storefront colours are **not hardcoded**. They come from each business's two
published colours via `lib/storefront-theme.ts`. The reference defines a
**preset**, not a replacement:

| Reference role | Theme variable | Rule |
|---|---|---|
| Olive (buttons, active chip) | `--sf-primary` | the business's primary colour |
| Orange (the one hot CTA) | `--sf-accent` | the business's secondary colour |
| Cream page | `--sf-canvas` | a near-white warm neutral, derived from primary |
| Cream sheet | `--sf-surface` | one step warmer than canvas |
| Inactive chip | `--sf-tint` | primary tinted ~88% toward white |
| Dark ink | `--sf-text` | near-black warmed toward the primary |
| Text on photos | fixed `#ffffff` + scrim | never themed; the scrim guarantees contrast |

So "Zema Global" with a different pair of brand colours gets the **same layout
and the same warmth**, with its own hue in the olive/orange slots. The Zema
pilot should be configured with `primaryColor: #3c3e1a` and
`secondaryColor: #d35b34` to match the reference exactly.

## 4. Typography

The reference uses a **high-contrast didone serif** for display and a small
geometric sans for everything else. We already ship the same idea:

| Role | Reference | Ours (already loaded in `app/t/layout.tsx`) |
|---|---|---|
| Display | Didone serif, tight leading | **Playfair Display SC** 700 |
| Body / UI | Small geometric sans | **Karla** 400-700 |

Rules taken from the image:

- Display sizes: hero headline ~34px, screen titles ~26px, card titles ~14px.
- **Letter-spaced uppercase micro-labels** everywhere: "GOOD FOOD. BRIGHTER
  MOMENTS.", "FRESH PESTO & SEASONAL GREENS", "DISCOVER A MEMORABLE DINING
  EXPERIENCE". ~9-10px, `letter-spacing: 0.14em`, `text-transform: uppercase`.
  This is the single most recognisable typographic trait of the reference.
- Prices use tabular figures and are the **second-heaviest** thing on a card
  after the title.

## 5. Screen 1 - Landing (`/<slug>`)

Top to bottom, as fractions of the screen height:

```
+------------------------------------------+  0%
| 9:41                    (status bar)     |  dark scrim over photo
| Savor                     (o)  (b)       |  logo left; avatar + bell chips right
| GOOD FOOD. BRIGHTER MOMENTS.             |  micro-label, letter-spaced
|                                          |
| Great Food Brings                        |  display serif, ~34px, white
| People Closer                            |
| Discover exceptional dining ...          |  one short paragraph
| [ Explore Menu  (>) ]                    |  ORANGE pill, the only hot CTA
|            . . .                         |  carousel dots
+------------------------------------------+  60%
|   (o)     (o)     (o)     (o)            |  4 quick actions: Order Food,
| Order   Book a   Offers  Nearby          |  Book a Table, Offers, Nearby
|                                          |  - olive circles, 11px labels
|  [ photo ] Menu        [ photo ] Reserv. |  2-up cards with a photo and
|  Explore our signature  Book your table  |  an arrow chip in the corner
+------------------------------------------+ 100%
```

Key traits:

1. **Full-bleed photo for the top 60%.** Dark scrim, heaviest at the bottom.
2. **Logo top-left, two round chips top-right** (avatar, notification bell with
   a red dot). Cream `#f8f3eb` circles, ~34px.
3. **Headline is the biggest type on any screen.** White, display serif, 2 lines.
4. **One orange pill.** It is the only orange element on the screen.
5. **A cream sheet rises from 60%** with rounded top corners and holds the rest.
6. **Quick actions:** four olive circles in a row with 11px labels beneath.
7. **Two teaser cards side by side**, each a photo with a caption bar and a
   small round arrow chip in the bottom-right corner.

Mapping to our data: logo -> `businessName`; headline -> `tagline`; quick
actions -> **Order Food** (scrolls to venues), **Book a Table** (FR-030, court
and room bookings), **Offers**, **Nearby** (other venues); teaser cards -> the
first two `venues` from `LandingPage`.

## 6. Screen 2 - Product detail (dish sheet)

```
+------------------------------------------+  0%
| 9:41                                     |  cream page
| (<)                              (...)   |  cream round chips: back, more
|  +------------------------------------+  |
|  |                                    |  |  photo in a ROUNDED CARD,
|  |        photo of the dish           |  |  edge-to-edge width, 47% tall,
|  |                                    |  |  corners ~24px, on cream
|  +------------------------------------+  |
|            . . . .                      |  carousel dots (4)
| Grilled Salmon                        (v)|  display serif ~24px; heart chip
| FRESH PESTO & SEASONAL GREENS           |  micro-label
| $24.00                                   |  price, ~22px, bold
| (*) 4.8 (320+)   (o) 25-30 min   (fl) 220 cal
|                                          |  three meta items, 11px
| Perfectly grilled salmon served over ... |  description, 13px
| Ingredients                               |  label
| [salmon] [herbs] [ricotta] [tomato] [lemon]
|                                          |  round photo chips, 36px, 9px labels
| [ - ]  [ 1 ]  [ + ]     [ Add to Order $24 ]
+------------------------------------------+ 100%
```

Key traits:

1. **The page is cream, the photo is a card.** Not a full-bleed hero. This is
   what makes it feel like a product page rather than a landing page.
2. **Back and "more" are cream chips on cream** - a subtle border sets them off.
3. **Name, micro-label, price** stack in that order, left-aligned.
4. **A meta row** with three icon+text pairs: rating, time, calories.
5. **Ingredients as round photo chips** with tiny labels under each.
6. **Sticky bottom bar:** a quantity stepper (cream pill with `-`, count, `+`)
   on the left and an olive **"Add to Order - price"** pill on the right. The
   price lives inside the button so the guest never has to look for it.

Mapping to our data: name -> `MenuItem.name`; micro-label -> `tags` joined;
price -> `priceKobo` via `formatNaira`; description -> `description`;
ingredients -> not stored today (open question, see section 10); the stepper
and Add button -> the existing `configuring` + `addLine()` flow in
`customer-order.tsx`, which already handles variants and modifiers.

## 7. Screen 3 - Menu (after scanning the QR)

```
+------------------------------------------+  0%
| 9:41                                     |  dark photo hero, 32% tall
| (<)                              (...)   |  cream round chips
| DISCOVER A MEMORABLE DINING EXPERIENCE   |  micro-label
| Our Menu                                 |  display serif ~26px, white
+------------------------------------------+  32%
| [ All ] [ Starters ] [ Main Course ] [ Desserts ]
|                                          |  chips; active = olive, rest = pale
|  +-------------+      +-------------+    |
|  |   photo     |      |   photo     |    |  2-column card grid
|  |             |      |             |    |  each card: photo (4:3),
|  | Truffle P.. |      | Ribeye Steak|    |  name, price, and a round
|  | $22.00  (+) |      | $28.00  (+) |    |  olive-ish (+) at bottom-right
|  +-------------+      +-------------+    |
|  |   photo     |      |   photo     |    |
|  | Caesar Sal..|      | Chocolate.. |    |
|  | $16.00  (+) |      | $12.00  (+) |    |
+------------------------------------------+  100%
```

Key traits:

1. **A short dark photo header (32%)** with a letter-spaced micro-label and the
   title "Our Menu". The current `CustomerOrder` already has a hero; this makes
   it shorter and puts the table label in the micro-label slot.
2. **A horizontal filter-chip row** stuck directly under the hero. Active chip
   is olive with cream text; inactive chips are pale `#e4dfd2` with dark text.
3. **Two-column card grid.** This is the biggest change from today's single
   list of rows. Photo on top (4:3), name and price below, a round add button
   at the bottom-right of each card.
4. Cards are cream with a soft shadow and ~16px corners.

Mapping to our data: chips -> `menu.categories` names; cards -> each
`category.items`; the (+) -> `setConfiguring(item)`; the bottom-right (+) must
be a **44px hit area** (the reference draws it ~26px; WCAG 2.5.8 needs more).

## 8. Motion

- Bottom sheet: rises 8px and fades in over 340ms (`sf-rise`, already defined
  in `app/t/layout.tsx`).
- Photo cross-fade 400ms, no autoplay (see `hero.tsx` for the WCAG reason).
- Everything else is static. There is no parallax and no scroll hijacking.
- `prefers-reduced-motion` is respected by the existing global rule.

## 9. What we deliberately do NOT copy

| Reference has | We do not | Why |
|---|---|---|
| Dollar prices | Use naira | `formatNaira`, non-negotiable |
| "Book a Table" quick action | Ship it in this pass | FR-030 bookings are a later milestone |
| Rating (4.8), calories | Show them | Not stored. Showing fake ones would be a lie. |
| Tiny 26px round buttons | Use them as-is | Hit area padded to 44px, icon stays small |
| A hamburger-style "more" (...) chip | Include it | Nothing to put in it yet |
| Notification bell with red dot | Include it | No customer notifications in v1 |
| Full-bleed hero on the detail screen | Copy it | The photo-card-on-cream layout is the point |

## 10. Open questions (do not invent answers)

1. **Ingredients** - the reference shows ingredient chips. `menu_items` has no
   ingredients column. Add one, or drop the row? **Ask the client.**
2. **Offers** - is there a promotions concept? Nothing in `requirements.md`.
3. **"Nearby"** - means "other venues of this business" or geolocation?
   Recommend: other venues, since there is no geo in v1.
4. **Preparation time** per dish - not stored. Worth adding?

## 11. How to pick this up in another session

```
1. Read this file. You do not need to open the image.
2. Run the dev server and open http://localhost:3000/t/reference.
3. Compare your work against the three screens there.
4. The preview components live in app/t/reference/ and use the SAME theme
   engine as the live pages (lib/storefront-theme.ts), so promoting a screen
   into app/t/[token]/ is a move, not a rewrite.
```

Verification commands used for the measurements in this file:

```
python _extract/tools/palette.py projects/vhm-orders/references/reference1.jpg
```
