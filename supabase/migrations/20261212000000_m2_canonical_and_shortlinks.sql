-- ============================================================================
-- M2 · Canonical URLs and short share links
-- ============================================================================
-- FR-002a: a business has exactly one canonical public URL.
-- FR-006a: businesses may have short share aliases that redirect to it.
--
-- The rule this schema enforces: a short link is a convenience for humans sharing
-- a link. It is NEVER what a QR code encodes, because a redirect is an extra hop
-- and an extra failure point between a guest scanning and seeing a menu, and
-- retiring a short-link domain would turn every printed sticker into a dead end.
-- ============================================================================

-- ── Canonical URL on the business ───────────────────────────────────────────
-- Path form is canonical at launch (`order.vhm.ng/<slug>`). Host and custom-domain
-- aliases redirect here until super admin promotes one (FR-002a).

do $$ begin
  create type canonical_kind as enum ('path', 'subdomain', 'custom_domain');
exception when duplicate_object then null; end $$;

alter table businesses
  add column if not exists canonical_kind canonical_kind not null default 'path',
  -- Set only when canonical_kind = 'custom_domain', e.g. order.zemasbar.com
  add column if not exists canonical_host text;

ALTER TABLE businesses
  drop constraint if exists businesses_canonical_host_required;
alter table businesses
  add constraint businesses_canonical_host_required check (
    (canonical_kind = 'custom_domain' and canonical_host is not null and length(trim(canonical_host)) > 0)
    or (canonical_kind <> 'custom_domain' and canonical_host is null)
  );

-- ── Short share links (FR-006a) ────────────────────────────────────────────

create table if not exists short_links (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  -- The path segment: `vhm.ng/<key>`
  key         text not null,
  -- Where it sends people. Denormalised for fast redirects without a join, and
  -- kept in sync by the application when the canonical URL changes.
  target_url  text not null,
  is_active   boolean not null default true,
  hit_count   bigint not null default 0,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint short_links_key_format check (
    key = lower(key)
    and key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and char_length(key) between 2 and 40
  ),
  constraint short_links_target_is_https check (target_url like 'https://%')
);

-- One active alias per key platform-wide. The partial predicate means a disabled
-- alias does not block the key forever, so a retired alias can be reassigned.
create unique index if not exists short_links_active_key
  on short_links (key)
  where is_active;

create index if not exists short_links_business_idx on short_links (business_id);

drop trigger if exists short_links_set_updated_at on short_links;
create trigger short_links_set_updated_at
  before update on short_links
  for each row execute function set_updated_at();

alter table short_links enable row level security;

-- A business may read its own aliases. Only super admin writes them, and the
-- redirect itself runs server-side with the service role.
drop policy if exists short_links_member_read on short_links;
create policy short_links_member_read on short_links
  for select to authenticated
  using (has_business_access(business_id));

-- ── Reserved short keys ────────────────────────────────────────────────────
-- A short key must never shadow a platform path. Enforced at request time by
-- lib/tenant.ts (RESERVED_PATHS) and additionally here, so a row created through
-- any path cannot capture /admin or /api.

ALTER TABLE short_links
  drop constraint if exists short_links_key_not_reserved;
alter table short_links
  add constraint short_links_key_not_reserved check (
    key not in (
      'api','admin','staff','manage','dashboard','account','login','logout',
      'register','signup','signin','auth','callback','webhooks','cron',
      'health','status','assets','static','images','t','s','book','bookings',
      'order','receipt','help','support','docs','legal','privacy','terms',
      'billing','payments','community','villageheadmaster','vhm','orders','www'
    )
  );

comment on table short_links is
  'Short share aliases (FR-006a). NEVER encode these in a QR code: use the canonical URL.';
comment on column businesses.canonical_host is
  'Set only when canonical_kind = custom_domain. All other hosts 301-redirect here.';
