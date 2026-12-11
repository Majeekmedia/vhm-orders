-- Verification queries for the M2 tenancy migration.
-- Run against the remote database and record the output as evidence.
-- This file is idempotent and read-only.

-- 1. Every expected table exists.
select table_name
from information_schema.tables
where table_schema = 'public'
order by table_name;

-- 2. RLS is enabled on every tenant-bearing table.
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'businesses','roles','role_permissions','business_members',
    'venues','service_points','platform_admins','signup_requests','audit_log'
  )
order by c.relname;

-- 3. The slug CHECK constraint actually rejects bad data.
--    Expected: ERROR on both statements.
-- insert into businesses (slug, name) values ('Admin', 'Bad');
-- insert into businesses (slug, name) values ('ab', 'Too short');

-- 4. Money columns are integers, never numeric.
select column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'businesses'
  and column_name like '%kobo'
order by column_name;

-- 5. QR tokens are 32 hex chars and unique.
select column_name, data_type, character_maximum_length
from information_schema.columns
where table_schema = 'public'
  and table_name = 'service_points'
  and column_name = 'qr_token';

-- 6. One pending signup per email is enforced by a partial unique index.
select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'signup_requests';

-- 7. The audit log cannot be updated or deleted.
select tgname as trigger_name, tgtype
from pg_trigger
where tgrelid = 'public.audit_log'::regclass
  and not tgisinternal;
