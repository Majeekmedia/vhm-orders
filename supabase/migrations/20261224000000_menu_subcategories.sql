-- ============================================================================
-- Menu sub-categories: a category may belong to one parent category
-- ============================================================================
-- The menu is flat today: "Starters", "Drinks", "Mains". Real menus nest - Drinks
-- splits into Alcoholic / Non-alcoholic / Beverages, and a food section splits into
-- Soups / Rice dishes / Grills.
--
-- This ADDS one nullable column and the rules that go with it. It is additive:
-- nothing is dropped, nothing is rewritten, and every existing row keeps working
-- (parent_id defaults to null, which means "top-level category", exactly today's
-- behaviour).
--
--   parent_id   The category this one belongs to, or NULL for a top-level category.
--               ON DELETE SET NULL - deleting a parent promotes its children back to
--               top level rather than silently deleting their items (items reference
--               their category with ON DELETE RESTRICT, so the categories cannot
--               vanish while they still hold dishes).
--
-- WHY ONE LEVEL, NOT AN ARBITRARY TREE
--
--   The customer menu shows one row of parent chips and, underneath it, one row of
--   sub-chips. A second row more than that would be a navigation widget on a phone,
--   not a menu. One level is what the UI can present honestly, so the database
--   refuses to hold a structure the UI cannot show.
-- ============================================================================

alter table menu_categories
  add column if not exists parent_id uuid references menu_categories (id) on delete set null;

comment on column menu_categories.parent_id is
  'Parent category, or NULL for a top-level category. One level only: a child cannot have children.';

/* Both lookups the console and the customer menu make: the children of a parent, and
   the root list. Scoped to the business, because that is always the filter. */
create index if not exists menu_categories_parent_idx
  on menu_categories (business_id, parent_id);

/* A category cannot be its own parent. Integer check cannot see another row, so this
   is a trigger rather than a CHECK constraint. */
create or replace function menu_categories_check_parent()
returns trigger
language plpgsql
as $$
declare
  parent_business uuid;
  parent_parent   uuid;
begin
  if new.parent_id is null then
    return new;
  end if;

  if new.parent_id = new.id then
    raise exception 'a category cannot be its own parent'
      using errcode = 'check_violation';
  end if;

  select business_id, parent_id
    into parent_business, parent_parent
  from menu_categories
  where id = new.parent_id;

  if parent_business is null then
    raise exception 'parent category % does not exist', new.parent_id
      using errcode = 'foreign_key_violation';
  end if;

  -- Cross-tenant nesting would make one business's category appear under another's.
  if parent_business <> new.business_id then
    raise exception 'parent category belongs to a different business'
      using errcode = 'check_violation';
  end if;

  -- One level only: the parent itself must be top-level.
  if parent_parent is not null then
    raise exception 'categories are one level deep; % is already a sub-category', new.parent_id
      using errcode = 'check_violation';
  end if;

  /*
   * The reverse guard: a category that already has children cannot become a child,
   * because its children would then be two levels down. Checked here rather than at
   * insert time because the parent may have gained children after this row existed.
   */
  if exists (select 1 from menu_categories where parent_id = new.id) then
    raise exception 'this category has sub-categories, so it cannot itself be nested'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists menu_categories_check_parent_trg on menu_categories;
create trigger menu_categories_check_parent_trg
  before insert or update of parent_id, business_id on menu_categories
  for each row execute function menu_categories_check_parent();
