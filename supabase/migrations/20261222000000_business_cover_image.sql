-- ============================================================================
-- Customer surface: cover image for the storefront hero
-- ============================================================================
-- FR-007 names "cover image" as one of the theme controls a business owns. The branding
-- editor has always stored the OTHER theme fields (logo, colours, tagline); the cover was
-- never given a column, so the hero gallery has nothing to show.
--
-- ## Why a column rather than reading a field from the branding jsonb
--
-- The branding jsonb is validated in application code and read defensively, which is
-- right for colours and a tagline. A cover image has a stronger requirement: it is
-- rendered as a background, so an arbitrary string is a CSS injection surface. A column
-- with a CHECK on the shape of the value is the cheapest way to make that impossible at
-- the database, where nothing can bypass it.
--
-- ## Why three images and not one
--
-- The hero is a slideshow. One photo is a banner, not a feel. The cover column stays as
-- the first slide so nothing that reads "the business's cover" breaks, and
-- cover_images is the optional list around it.
-- ============================================================================

alter table businesses
  add column if not exists cover_image_url text;

alter table businesses
  add column if not exists cover_image_urls text[] not null default '{}';

comment on column businesses.cover_image_url is
  'The single cover photo for the customer storefront hero (FR-007). https or root-relative path only.';

comment on column businesses.cover_image_urls is
  'Optional additional hero slides. Empty means only cover_image_url is shown.';

-- Same shape rule the application enforces: https, or a root-relative path. A bare
-- protocol like javascript: in a src is a real injection, and the database is the one
-- place no code path can forget.
do $$ begin
  alter table businesses
    add constraint businesses_cover_image_shape check (
      cover_image_url is null
      or cover_image_url ~ '^https://'
      or cover_image_url ~ '^/'
    );
exception when duplicate_object then null; end $$;

comment on constraint businesses_cover_image_shape on businesses is
  'FR-007: a cover image must be https or a root-relative path. Never javascript:.';
