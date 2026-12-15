-- ============================================================================
-- Venues become first-class products: slug, cover image, description
-- ============================================================================
-- The landing page (FR-009a) shows a business's venues as cards. A card needs a name, a
-- type, a photograph and a sentence - and a link so the guest can see that venue's own
-- menu. Names and kinds exist; the other three do not.
--
--   slug         the URL segment: /zema/v/<slug>. Unique within a business, so two
--                businesses may both have a "restaurant" without colliding, and one
--                business cannot have two venues with the same address.
--   cover_image  the card photograph, same shape rule as the business cover.
--   description  one or two sentences for the card.
--
-- WHY A SLUG RATHER THAN THE UUID
--
--   /zema/v/3f2a9c1e-... is a URL nobody can say out loud or write on a receipt. The
--   slug is what a staff member reads to a guest, and what survives if a venue row is
--   ever recreated. It is generated from the name and editable afterwards.
--
-- WHY NOT /zema/<slug>
--
--   /zema/t/<token> already uses the first segment for the QR route. A venue slug there
--   would have to be checked against the token grammar on every request, and a venue
--   called "t" would shadow the QR path. The /v/ prefix makes the two impossible to
--   confuse.
-- ============================================================================

alter table venues
  add column if not exists slug text,
  add column if not exists cover_image_url text,
  add column if not exists description text not null default '';

comment on column venues.slug is
  'URL segment for the venue page: /<business>/v/<slug>. Unique per business. Nullable until backfilled.';
comment on column venues.cover_image_url is
  'Card photograph for the venue on the landing page (FR-009a). https or root-relative.';
comment on column venues.description is
  'One or two sentences shown on the venue card. 280 characters maximum.';

/*
 * A slug is lowercase letters, digits and single hyphens - the same grammar as a
 * business slug, so the two read consistently in a URL.
 */
do $$ begin
  alter table venues
    add constraint venues_slug_shape check (
      slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table venues
    add constraint venues_slug_length check (slug is null or char_length(slug) between 3 and 40);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table venues
    add constraint venues_description_len check (char_length(description) <= 280);
exception when duplicate_object then null; end $$;

/*
 * The same safety rule as the business cover: a cover is rendered as a background, so a
 * javascript: src must be impossible at the database rather than only in code.
 */
do $$ begin
  alter table venues
    add constraint venues_cover_image_shape check (
      cover_image_url is null
      or cover_image_url ~ '^https://'
      or cover_image_url ~ '^/'
    );
exception when duplicate_object then null; end $$;

/*
 * Unique per business, not globally: "restaurant" is the obvious slug for a restaurant,
 * and two different businesses must both be allowed to use it. A partial index because
 * the column starts null.
 */
create unique index if not exists venues_business_slug_key
  on venues (business_id, slug)
  where slug is not null;

-- ── Backfill ──────────────────────────────────────────────────────────────
-- Give every existing venue a slug from its name, so no venue is left unlinked.
-- A collision (two "Restaurant"s) is resolved by appending a number.
do $$
declare
  v record;
  candidate text;
  n integer;
begin
  for v in select id, business_id, name from venues where slug is null order by created_at loop
    candidate := lower(regexp_replace(coalesce(v.name, 'venue'), '[^a-zA-Z0-9]+', '-', 'g'));
    candidate := trim(both '-' from candidate);
    if char_length(candidate) < 3 then
      candidate := 'venue';
    end if;
    candidate := left(candidate, 40);

    n := 0;
    while exists (select 1 from venues where business_id = v.business_id and slug = candidate) loop
      n := n + 1;
      candidate := left(trim(both '-' from candidate), 36) || '-' || n;
    end loop;

    update venues set slug = candidate where id = v.id;
  end loop;
end $$;
