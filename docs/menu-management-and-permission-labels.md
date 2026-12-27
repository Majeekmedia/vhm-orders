# Menu management and plain-language permission labels (D23)

Client feedback, 2026-12-27 (via Alex at Dora's bar, reported by the owner):

> "alex complained about not being able to edit, delete manage menu items, categories
> and even variants of menu items, particularly he didnt see where to add the variants
> after adding the menu item only to notice he has to go back to the console and click
> on variants link which is standing on its own, he prefers as he adds the items he
> should be able to manage the item by probably clicking through the item and seeing
> all available options to manage the item, edit, delete, add variants and the rest
> instead of having to seperately go elsewhere after adding the items. particularly i
> noticed alot of these things dont have edit and delete features which needs to be
> there ... then also, since the business owners are not technical like me the developer
> they find it hard understanding the permissions. can we simplify the permission labels
> so non technical persons can know and understand what each permissions mean when they
> activate or deactivate it for their staffs?"

Two separate problems, one root cause: the menu editor had no way to act on a dish once
it existed, and the permission editor spoke in the platform's vocabulary rather than
the owner's.

## 1. The item panel: everything about a dish in one place

### What was wrong

A dish's life was spread over four screens, and the one screen that mattered had
nothing on it:

| Task | Before |
|---|---|
| Add the dish | `/console/menu` |
| Edit its name or price | **no screen at all** - `updateItemAction` existed in `actions.ts` and no UI called it |
| Add Full/Half variants | `/console/variants` (a separate page, "standing on its own") |
| Attach add-ons | `/console/addons` |
| Track or count stock | `/console/stock` |
| Hide it | `/console/menu` (only Hide/Show - no archive, no delete) |
| Delete it | **nothing** |
| Rename / delete a category | **nothing** |

So an owner who added a dish and then wanted a "Large" option had to know that a page
called "Variants" existed elsewhere in the console. Alex did not.

### What it is now

Click a dish's name and a panel opens **in place**, inside its category, with five
tabs:

- **Edit** - name, price, description, category (move it), station (who prepares it).
- **Variants** - the item's existing options with name, price difference and default
  badge; add one; rename or re-price one; remove one; make one the default.
- **Add-ons** - every add-on group in the business with an Attach / Detach button.
- **Stock** - turn stock tracking on or off with a low-stock threshold; record an
  adjustment (delta + reason + note). Only shown to someone holding `stock.adjust`.
- **Hide / delete** - hide or show (one click back), archive (keeps the record), or
  delete behind a two-step confirmation.

The row itself shows what the dish carries: a `N variants` badge, an `add-ons` badge,
the station, stock level, and a hint line ("Click the name to edit it, add variants or
add-ons, or track its stock") so the affordance is discoverable without being told.

The other pages still work - `/console/variants`, `/console/addons`, `/console/stock`
are unchanged. The panel is additive: it is now simply possible to do all of it
without leaving the menu.

### Category controls

Each category header gains **Edit** (rename, and move between top level and a parent),
and each section has an "Archive or delete this category" control at its **foot**.

Archive is off-menu but kept. Delete is refused with a sentence naming the count when
the category still has dishes:

> "Mains" still has 3 items. Move them to another category, or delete them, then delete
> the category.

Deleting a category does **not** delete its sub-categories: `parent_id` is
`ON DELETE SET NULL`, so they are promoted to top level, and the message says so.

### Why archive exists as well as delete

`stock_adjustments` is append-only - a DELETE raises `restrict_violation` while the
owning business exists. So an item that has ever had stock counted cannot be deleted,
ever. Three states is the honest model:

| State | On the customer menu | Row kept | Stock history kept |
|---|---|---|---|
| active | yes | yes | yes |
| hidden | no | yes | yes |
| archived | no | yes | yes |
| deleted | - | no | only if there never was any |

The delete action checks the adjustment count **before** attempting the delete, so the
owner gets "hide or archive it instead" rather than an unreadable constraint error.

Past orders are unaffected by a delete: `order_items` snapshots the name and unit price
and its `item_id` is `ON DELETE SET NULL`, so every old receipt still reads correctly.

## 2. Plain-language permission labels

`PERMISSIONS` was `Record<key, string>` where the string was a technical paraphrase
("View orders for assigned venues only", "Create and edit categories, items, variants
and modifiers"). The role editor showed the **raw key** in monospace with that
description underneath, and the staff detail editor showed the raw key with no
explanation at all.

It is now `Record<key, { label, description }>`:

```ts
'menu.edit': {
  label: 'Edit the menu',
  description: 'Add, edit and remove categories, dishes, prices, options and add-ons.',
},
'order.read.station': {
  label: 'See orders for their station',
  description: 'View only the orders for the station(s) they work, such as Bar or Kitchen.',
},
```

- The **label** is the checkbox's name in bold. It contains no dot, no underscore, and
  is never the raw key - a unit test enforces all three, because "a label that is just
  the key" is the exact failure this change fixes.
- The **description** is the one sentence underneath: what turning it on lets the
  person do.
- The raw key stays available where it belongs: as the checkbox `value` (the form
  field), as `data-permission` on the label, and in `permissionLabel()` /
  `permissionDescription()` for anyone who needs the identifier.

Both editors now read the same catalogue: `app/console/roles/role-manager.tsx` (which
previously carried its own 35-entry `DESCRIPTION_BY_PERMISSION` copy) and
`app/console/staff/staff-manager.tsx`'s per-member permission editor. One source of
wording means the two screens cannot drift.

`permissionLabel(unknown)` falls back to the raw string rather than throwing, so a
stale permission left in an old role row still renders something.

## 3. New server actions

All in `app/console/menu/actions.ts`, all guarded `menu.edit` and all scoped with
`.eq('business_id', context.business.id)` because the service client bypasses RLS:

| Action | Notes |
|---|---|
| `updateCategoryAction` | rename, and move between top level and a parent. Mirrors the `menu_categories_check_parent` trigger's four rules in readable sentences, including the reverse guard (a category with children cannot itself be nested). |
| `deleteCategoryAction` | refuses when the category still holds items (FK is `ON DELETE RESTRICT`); `parent_id` is `SET NULL`, so children survive as top-level. |
| `archiveCategoryAction` | `status = 'archived'`. |
| `deleteItemAction` | refuses when `stock_adjustments` has rows for the item, naming the reason and suggesting archive. |
| `archiveItemAction` | `status = 'archived'`. |
| `updateItemAction` | extended: still name / description / price, and now also `categoryId` (move) and `stationId`. Both are optional in the form - when the field is absent the column is left alone, so an older caller cannot accidentally clear a station. |

And in `app/console/variants/actions.ts`:

| Action | Notes |
|---|---|
| `updateVariantAction` | rename and/or change the price delta, validated with `validateVariantInput` (siblings exclude itself, or a rename would always collide with the name it is replacing) and `parseVariantDeltaToKobo`. |

## 4. Files

New:

- `app/console/menu/item-panel.tsx` - the tabbed panel.
- `app/console/menu/ui.tsx` - badge, buttons, price preview, form error/result, styles.
  Extracted so the manager and the panel cannot drift into two different-looking
  screens.
- `app/console/menu/menu-types.ts` - view types shared by the page (server), manager
  and panel (client).
- `tests/db/menu-crud.test.ts` - 7 tests against the real schema.

Changed:

- `app/console/menu/actions.ts`, `menu-manager.tsx`, `page.tsx`.
- `app/console/variants/actions.ts`.
- `lib/permissions.ts` - the `PermissionDefinition` shape plus `permissionLabel` /
  `permissionDescription`; `lib/roles.ts` re-exports both.
- `app/console/roles/role-manager.tsx`, `app/console/staff/staff-manager.tsx`.
- `lib/permissions.test.ts` - updated for the new shape, plus label-quality tests.

The menu page now loads variants, add-on groups, option counts and item-to-group links
in the same pass as the categories and items, so opening a panel is not a round trip.
`menu_variants`, `modifiers` and `item_modifier_groups` carry no `business_id`, so they
are filtered by the business's own item and group ids - the same boundary the add-ons
page uses.

## 5. Verification (actually run)

- `tsc --noEmit` clean.
- `npm run test` - **857 passed (52 files)**.
- `npm run build` clean, including `scripts/check-client-secrets.mjs`.
- `vitest run --config vitest.db.config.mts tests/db/menu-crud.test.ts` - **7 passed**:
  non-empty category delete refused `23503` then allowed once emptied; item with stock
  history refused `23001` while a plain item deletes; a deleted dish leaves its
  `order_items` line with `item_id = null` and the name and price intact; archive hides
  the item from the `neq('status','archived')` query while keeping its variant; an item
  can be recategorised and assigned to a station; a variant's name and delta can be
  edited; a category with children cannot itself be nested.
- Production (`https://order.vhm.ng`, throwaway tenant, deleted afterwards):
  - `/console/menu` renders; add a category, add an item; clicking the item opens the
    panel with tabs `Edit | Variants | Add-ons | Stock | Hide / delete`.
  - Adding a variant from the panel persists it (`menu_variants` row with
    `price_delta_kobo: 50000, is_default: true`) and the panel stays open showing it.
  - Editing the price from the Edit tab persists (`base_price_kobo: 300000`).
  - The delete tab renders its confirmation copy.
  - `/console/roles` renders the plain-language labels ("Edit the menu", "Manage roles",
    "Business details and settings", "See the menu") with the raw `menu.edit` present
    only as `data-permission`, never as visible text.
- Throwaway tenants and users: `zz-menu-%`, `zz-vprobe-%`, `zz-label-%`, `zz-mcrud-%`
  all at 0; 0 leftover test users.

### The one thing to know

Deleting an item that has stock history is refused **by the database**, on purpose
(`stock_adjustments` append-only). The action checks first and says "hide or archive
it instead". This is not a workaround to be removed later - erasing stock history is
not something an owner should be able to do.
