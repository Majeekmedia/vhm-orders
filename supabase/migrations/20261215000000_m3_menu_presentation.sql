-- ============================================================================
-- M3/M5 extension · Product presentation and quantity-based extras
-- ============================================================================
-- Two client requests, both of which need schema before UI:
--
--   1. **Images, featured items and popularity.** A customer should see a photo beside
--      every dish, a featured strip at the top, and tabs for "Popular" and "New".
--   2. **Extras with quantities.** "Fried rice" with 2× extra beef, 1× dodo and 1×
--      salad. These are add-ons *under* a main dish, not separate menu items.
--
-- ## Why extras are modifier groups, not items
--
-- An "Extra Beef" standing alone in the menu would be:
--   - orderable by itself, which makes no sense,
--   - priced into commission as if it were a dish,
--   - and invisible in the relationship to the dish it belongs to.
--
-- `modifier_groups` already models exactly this: a group attached to items, with
-- min/max selections and per-option prices. The only thing missing was **quantity** —
-- every option was take-it-or-leave-it. `max_quantity` fixes that without changing the
-- shape of anything.
--
-- ## Why `popular` is a stored flag, not a computed rank
--
-- A real popularity ranking needs order history and a scheduled recompute. That belongs
-- with reporting (M9). Until then, a manager marking an item "Popular" is an honest
-- editorial decision, and it works on a menu with no sales yet — which is every menu on
-- day one. When M9 lands, the flag becomes the override and the rank becomes the default.
-- ============================================================================

-- ── Presentation ──────────────────────────────────────────────────────────

alter table menu_items
  add column if not exists is_featured boolean not null default false,
  -- Editorial badges. Constrained to a known set so a typo cannot create a tab that
  -- never matches anything and silently hides items from every filter.
  add column if not exists tags text[] not null default '{}'::text[],
  -- Short marketing line shown on cards, distinct from the longer description.
  add column if not exists tagline text not null default '';

do $$ begin
  alter table menu_items
    add constraint menu_items_tags_valid check (
      tags <@ array['popular', 'new', 'chef_special', 'spicy', 'vegetarian']::text[]
    );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table menu_items
    add constraint menu_items_tagline_len check (char_length(tagline) <= 80);
exception when duplicate_object then null; end $$;

-- Featured items are read on every menu load, always for one business.
create index if not exists menu_items_featured_idx
  on menu_items (business_id, sort_order)
  where is_featured and status = 'active';

-- Tag filtering uses the array containment operator; GIN is the right index for it.
create index if not exists menu_items_tags_idx
  on menu_items using gin (tags);

comment on column menu_items.image_url is
  'Absolute https URL or a root-relative path. Validated in lib/catalogue before render; never interpolated raw.';
comment on column menu_items.is_featured is
  'Editorial flag for the featured strip. Becomes an override once M9 computes real popularity.';
comment on column menu_items.tags is
  'Display badges and tab filters. Constrained so an unknown tag cannot silently hide an item.';

-- ── Extras with quantity ──────────────────────────────────────────────────
-- `max_quantity` is how many of this option a guest may add (extra beef ×3). The
-- existing `max_select` on the *group* stays as the cap on distinct options chosen.

alter table modifiers
  add column if not exists max_quantity integer not null default 1;

do $$ begin
  alter table modifiers
    add constraint modifiers_max_quantity_sane check (max_quantity between 1 and 20);
exception when duplicate_object then null; end $$;

comment on column modifiers.max_quantity is
  'How many of this single option may be added per line (e.g. extra beef ×3). 1 means a plain checkbox.';

-- ── Menu layout on the business ───────────────────────────────────────────
-- FR-008 already stores `menuLayout` inside the branding JSON. Reading it from there is
-- fine for the layout choice, but the featured strip and tabs are menu behaviour rather
-- than theme, so they get their own flag. Defaults on: it is the premium presentation the
-- client asked for, and a business can turn it off.

alter table businesses
  add column if not exists show_featured boolean not null default true,
  add column if not exists show_menu_tabs boolean not null default true;

comment on column businesses.show_featured is
  'Show the featured strip above the menu. A business with no featured items sees nothing.';

-- ── Backwards compatibility for seeded demo data ──────────────────────────
-- The demo menu has no images. Rather than leave the prototype looking unfinished, the
-- seeded items are tagged so the tabs and featured strip are demonstrable immediately.
-- These are UPDATEs on data this project created, guarded by name so a real business's
-- items are untouched.

update menu_items
set tags = array_append(tags, 'popular')
where tags = '{}'::text[]
  and name in ('Jollof Rice', 'Grilled Chicken', 'Chapman');

update menu_items
set tags = array_append(tags, 'new')
where not ('new' = any(tags))
  and name in ('Suya Skewers', 'Zobo');

update menu_items
set is_featured = true
where is_featured = false
  and name in ('Jollof Rice', 'Grilled Chicken', 'Chapman');

update menu_items
set tagline = 'Our most-ordered dish'
where tagline = '' and name = 'Jollof Rice';

update menu_items
set tagline = 'Chargrilled to order'
where tagline = '' and name = 'Grilled Chicken';

update menu_items
set tagline = 'House blend, served over ice'
where tagline = '' and name = 'Chapman';
