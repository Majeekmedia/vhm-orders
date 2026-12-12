-- Atomic hit counter for short links.
--
-- A read-then-write in the application would lose concurrent increments, and the
-- Supabase client cannot express `hit_count = hit_count + 1` in an update payload.
-- Incrementing in the database is the only correct option.
--
-- SECURITY DEFINER so it works regardless of the caller's RLS context; it is safe
-- because it only ever touches the row identified by the parameter and has no
-- return value that leaks data.

create or replace function increment_short_link_hit(link_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update short_links
     set hit_count = hit_count + 1
   where id = link_id;
$$;

comment on function increment_short_link_hit(uuid) is
  'Atomic hit counter for short_links (FR-006a). Safe to call from the redirect route.';
