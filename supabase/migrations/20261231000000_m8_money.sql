-- ============================================================================
-- M8 · Money — payments, webhook idempotency, ledger, wallet, payouts
-- ============================================================================
-- Requirements: FR-027, FR-028, FR-029, FR-030, FR-031, FR-031a, FR-032,
--               FR-033, FR-034, FR-035, FR-036
--
-- ## The five ideas that shape this schema
--
-- 1. **The ledger is the truth; the balance is derived from it.** `ledger_entries`
--    is the single record of every money movement. `wallets.cached_balance_kobo`
--    exists only so a read is cheap, and a trigger keeps it equal to the ledger
--    sum after every insert. If the cache and the ledger ever disagree, the ledger
--    wins — always (design.md, "Decided: append-only ledger").
--
-- 2. **The ledger is append-only, enforced by a trigger.** UPDATE is refused for
--    every role including the service role. DELETE is refused while the owning
--    business exists (the tampering case) and allowed only during a tenant cascade,
--    exactly like `stock_adjustments` and `order_status_events` before it.
--
-- 3. **Idempotency is a database constraint, not application logic.**
--    `webhook_events (provider, event_id)` is UNIQUE, so a webhook delivered three
--    times is processed once. Every ledger entry carries a deterministic
--    `reference` (e.g. `order_payment:<order>`) that is UNIQUE, so a retried
--    posting cannot double-credit.
--
-- 4. **The gateway fee never touches the business's balance (FR-031).** It is a
--    platform cost, recorded in `platform_ledger_entries` where a negative margin
--    is visible and reportable (FR-031a) rather than hidden.
--
-- 5. **Cash orders produce no ledger entries (AC-003).** No payment row, no
--    commission, no reserve — the platform never touches cash money.
--
-- ## Amount sign convention
--
--   `amount_kobo` is SIGNED: positive credits the business, negative debits it.
--   `balance_after_kobo` is the running total after the entry, for audit
--   readability only — it is never read back to decide a balance.
--
--   available balance = SUM(ledger_entries.amount_kobo) for the wallet
--   held reserve      = SUM(amount_kobo) over reserve_hold and reserve_release
--                       entries (positive while held, zero once released)
--   total owed to the business = available + held
--
--   (FR-034's own acceptance example does not add up — see the note in
--   .aidev/evidence/M8-verification.md. The RULES are implemented as written in
--   requirements.md business rules 3-6; the example's arithmetic is flagged for
--   the client to confirm.)
-- ============================================================================

-- ── Enums ──────────────────────────────────────────────────────────────────

do $$ begin
  create type payout_status as enum (
    'requested', 'approved', 'processing', 'paid', 'failed', 'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  /*
   * The business-facing ledger entry types. `gateway_fee` is deliberately NOT here:
   * FR-031 says the business ledger must not show the gateway fee as a deduction.
   * The gateway fee is a platform cost and lives in `platform_ledger_entries`.
   */
  create type ledger_entry_type as enum (
    'order_payment', 'commission', 'reserve_hold', 'reserve_release',
    'refund', 'payout', 'payout_reversal', 'adjustment'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type platform_entry_type as enum (
    'commission_income', 'service_fee_income', 'gateway_fee_expense'
  );
exception when duplicate_object then null; end $$;

-- ── Payments (one row per online payment attempt, FR-027, FR-028) ──────────

create table if not exists payments (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references businesses (id) on delete cascade,
  order_id        uuid not null references orders (id) on delete cascade,

  provider        text not null default 'paystack',
  -- The reference sent to Paystack and echoed back on the webhook. UNIQUE so a
  -- second payment attempt gets its own reference and a retried webhook always
  -- resolves to one row.
  provider_ref    text not null,
  amount_kobo     bigint not null,
  currency        char(3) not null default 'NGN',

  status          text not null default 'pending',
  -- The gateway fee reported by Paystack on this transaction, recorded for
  -- platform margin (FR-031a). Never deducted from the business.
  gateway_fee_kobo bigint,
  verified_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint payments_provider_ref_unique unique (provider_ref),
  constraint payments_amount_positive check (amount_kobo > 0),
  constraint payments_status_valid check (
    status in ('pending', 'success', 'failed', 'abandoned', 'quarantined')
  ),
  constraint payments_currency_upper check (currency = upper(currency)),
  constraint payments_gateway_fee_non_negative check (
    gateway_fee_kobo is null or gateway_fee_kobo >= 0
  )
);

create index if not exists payments_order_idx on payments (order_id);
create index if not exists payments_business_idx on payments (business_id, created_at desc);
create index if not exists payments_status_idx on payments (status) where status = 'pending';

drop trigger if exists payments_set_updated_at on payments;
create trigger payments_set_updated_at
  before update on payments
  for each row execute function set_updated_at();

-- ── Webhook events (idempotency, FR-028, NFR-005) ──────────────────────────

create table if not exists webhook_events (
  id            bigserial primary key,
  provider      text not null,
  -- Deterministic per event: `<event>:<data.id>` (or `<event>:<data.reference>`).
  -- UNIQUE is what makes a retried delivery a no-op rather than a second credit.
  event_id      text not null,
  payload_hash  text not null default '',
  event_type    text not null default '',
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  -- Human-readable outcome of processing: 'credited', 'duplicate', 'quarantined',
  -- 'ignored:<event>'. Kept so an operator can see what happened after the fact.
  result        text not null default '',

  constraint webhook_events_provider_event_unique unique (provider, event_id)
);

create index if not exists webhook_events_received_idx
  on webhook_events (provider, received_at desc);

-- ── Wallets (one per business; balance is DERIVED, this is a cache) ────────

create table if not exists wallets (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null unique references businesses (id) on delete cascade,
  currency             char(3) not null default 'NGN',
  -- A read cache of SUM(ledger_entries.amount_kobo). NEVER the authority: the
  -- trigger below rewrites it from the ledger on every insert, and lib/ledger.ts
  -- derives the balance from the entries.
  cached_balance_kobo  bigint not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),

  constraint wallets_currency_upper check (currency = upper(currency))
);

drop trigger if exists wallets_set_updated_at on wallets;
create trigger wallets_set_updated_at
  before update on wallets
  for each row execute function set_updated_at();

-- ── Ledger entries (append-only, the single source of truth) ───────────────

create table if not exists ledger_entries (
  id           uuid primary key default gen_random_uuid(),
  wallet_id    uuid not null references wallets (id) on delete cascade,
  business_id  uuid not null references businesses (id) on delete cascade,
  order_id     uuid references orders (id) on delete set null,
  -- No inline payout_id FK here: `payouts` is created later in this file, so the
  -- foreign key is added after that table exists (see below).
  payout_id    uuid,

  entry_type   ledger_entry_type not null,
  -- SIGNED: credit +, debit −
  amount_kobo  bigint not null,
  -- Running total after this entry. Audit readability ONLY; never read back to
  -- decide a balance. The balance is always SUM(amount_kobo).
  balance_after_kobo bigint not null,
  memo         text not null default '',
  -- Deterministic, unique: `order_payment:<orderId>`, `commission:<orderId>`,
  -- `reserve_hold:<orderId>`, `reserve_release:<holdEntryId>`, `payout:<payoutId>`.
  -- The UNIQUE constraint turns a retried posting into a no-op (FR-028).
  reference    text not null,
  -- For a reserve_release: the reserve_hold entry it releases. UNIQUE below
  -- guarantees a hold is released at most once.
  releases_entry_id uuid references ledger_entries (id) on delete set null,
  created_at   timestamptz not null default now(),

  constraint ledger_entries_reference_unique unique (reference),
  constraint ledger_entries_amount_nonzero check (amount_kobo <> 0),
  constraint ledger_entries_memo_len check (char_length(memo) <= 500)
);

-- A reserve hold can be released at most once.
create unique index if not exists ledger_entries_one_release_per_hold
  on ledger_entries (releases_entry_id)
  where releases_entry_id is not null;

create index if not exists ledger_entries_wallet_idx
  on ledger_entries (wallet_id, created_at desc);
create index if not exists ledger_entries_business_idx
  on ledger_entries (business_id, created_at desc);
create index if not exists ledger_entries_order_idx
  on ledger_entries (order_id) where order_id is not null;

-- Unreleased reserve holds, for the release sweep (FR-034).
create index if not exists ledger_entries_reserve_hold_idx
  on ledger_entries (business_id, created_at)
  where entry_type = 'reserve_hold';

-- Append-only: UPDATE is always refused; DELETE is refused while the owning
-- business exists (tampering) and allowed only when the business is gone
-- (tenant cascade), mirroring the m3 stock_adjustments fix.
create or replace function ledger_entries_is_append_only()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from businesses b where b.id = old.business_id) then
      raise exception
        'ledger_entries is append-only; record a compensating entry instead'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  raise exception
    'ledger_entries is append-only; record a compensating entry instead'
    using errcode = 'restrict_violation';
end;
$$;

drop trigger if exists ledger_entries_append_only on ledger_entries;
create trigger ledger_entries_append_only
  before update or delete on ledger_entries
  for each row execute function ledger_entries_is_append_only();

comment on function ledger_entries_is_append_only() is
  'Refuses UPDATE always. Refuses DELETE while the owning business exists; permits it during tenant cascade deletion.';

-- Keep the wallet cache equal to the ledger on every insert. The cache is never
-- the authority; this trigger just means a cheap read agrees with the ledger.
create or replace function ledger_entries_sync_wallet_cache()
returns trigger
language plpgsql
as $$
begin
  update wallets
     set cached_balance_kobo = (
           select coalesce(sum(amount_kobo), 0)
             from ledger_entries
            where wallet_id = new.wallet_id
         )
   where id = new.wallet_id;
  return new;
end;
$$;

drop trigger if exists ledger_entries_sync_wallet_cache on ledger_entries;
create trigger ledger_entries_sync_wallet_cache
  after insert on ledger_entries
  for each row execute function ledger_entries_sync_wallet_cache();

-- ── Platform ledger (margin per order, FR-031, FR-031a) ────────────────────
-- Platform-side money: commission earned, service fee earned, gateway fee paid.
-- Separate from the business ledger because the gateway fee must NEVER appear as
-- a deduction to a business (FR-031). A negative sum here is the point: it makes
-- a loss-making order visible instead of silent (FR-031a).

create table if not exists platform_ledger_entries (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references businesses (id) on delete cascade,
  order_id     uuid references orders (id) on delete set null,

  entry_type   platform_entry_type not null,
  -- SIGNED: positive is platform income, negative is platform cost.
  amount_kobo  bigint not null,
  memo         text not null default '',
  reference    text not null,
  created_at   timestamptz not null default now(),

  constraint platform_ledger_reference_unique unique (reference),
  constraint platform_ledger_amount_nonzero check (amount_kobo <> 0)
);

create index if not exists platform_ledger_order_idx
  on platform_ledger_entries (order_id) where order_id is not null;
create index if not exists platform_ledger_business_idx
  on platform_ledger_entries (business_id, created_at desc);

create or replace function platform_ledger_entries_is_append_only()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from businesses b where b.id = old.business_id) then
      raise exception
        'platform_ledger_entries is append-only'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  raise exception 'platform_ledger_entries is append-only'
    using errcode = 'restrict_violation';
end;
$$;

drop trigger if exists platform_ledger_entries_append_only on platform_ledger_entries;
create trigger platform_ledger_entries_append_only
  before update or delete on platform_ledger_entries
  for each row execute function platform_ledger_entries_is_append_only();

-- ── Bank accounts (payout destinations, FR-033, FR-035) ───────────────────
-- The account number is stored MASKED only (last four). The Paystack
-- `recipient_code` is the credential that actually moves money.

create table if not exists bank_accounts (
  id                    uuid primary key default gen_random_uuid(),
  business_id           uuid not null references businesses (id) on delete cascade,
  bank_code             text not null,
  bank_name             text not null default '',
  account_number_masked text not null,
  account_name          text not null default '',
  recipient_code        text not null,
  is_default            boolean not null default false,
  created_at            timestamptz not null default now(),

  constraint bank_accounts_bank_code_nonempty check (char_length(btrim(bank_code)) > 0),
  constraint bank_accounts_account_masked_nonempty check (char_length(btrim(account_number_masked)) > 0),
  constraint bank_accounts_recipient_code_nonempty check (char_length(btrim(recipient_code)) > 0),
  constraint bank_accounts_recipient_unique unique (business_id, recipient_code)
);

create index if not exists bank_accounts_business_idx
  on bank_accounts (business_id, created_at desc);

-- At most one default account per business.
create unique index if not exists bank_accounts_one_default
  on bank_accounts (business_id)
  where is_default;

-- ── Payouts (FR-033, FR-034, FR-035, FR-036) ───────────────────────────────

create table if not exists payouts (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references businesses (id) on delete cascade,
  amount_kobo     bigint not null,
  status          payout_status not null default 'requested',
  bank_account_id uuid references bank_accounts (id) on delete set null,
  requested_by    uuid references auth.users (id) on delete set null,
  approved_by     uuid references auth.users (id) on delete set null,
  provider_ref    text,
  failure_reason  text not null default '',
  requested_at    timestamptz not null default now(),
  processed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint payouts_amount_positive check (amount_kobo > 0),
  constraint payouts_failure_reason_len check (char_length(failure_reason) <= 500)
);

create index if not exists payouts_business_idx
  on payouts (business_id, created_at desc);
create index if not exists payouts_status_idx
  on payouts (status, requested_at);

drop trigger if exists payouts_set_updated_at on payouts;
create trigger payouts_set_updated_at
  before update on payouts
  for each row execute function set_updated_at();

-- `ledger_entries.payout_id` was declared without its FK because `payouts` is
-- created later in this file. Add the constraint now that the target exists.
do $$ begin
  alter table ledger_entries
    add constraint ledger_entries_payout_fk
    foreign key (payout_id) references payouts (id) on delete set null;
exception when duplicate_object then null; end $$;

create index if not exists ledger_entries_payout_idx
  on ledger_entries (payout_id) where payout_id is not null;

-- ── Row Level Security ─────────────────────────────────────────────────────
-- Members may read their own business's money records. All writes happen through
-- the service client after a policy check, so no permissive write policy exists.

alter table payments                enable row level security;
alter table webhook_events          enable row level security;
alter table wallets                 enable row level security;
alter table ledger_entries          enable row level security;
alter table platform_ledger_entries enable row level security;
alter table bank_accounts           enable row level security;
alter table payouts                 enable row level security;

drop policy if exists payments_member_read on payments;
create policy payments_member_read on payments
  for select to authenticated
  using (has_business_access(business_id));

-- webhook_events are platform records: no tenant policy at all (service role only).

drop policy if exists wallets_member_read on wallets;
create policy wallets_member_read on wallets
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists ledger_entries_member_read on ledger_entries;
create policy ledger_entries_member_read on ledger_entries
  for select to authenticated
  using (has_business_access(business_id));

-- Platform ledger is platform-only: no tenant policy (service role only).

drop policy if exists bank_accounts_member_read on bank_accounts;
create policy bank_accounts_member_read on bank_accounts
  for select to authenticated
  using (has_business_access(business_id));

drop policy if exists payouts_member_read on payouts;
create policy payouts_member_read on payouts
  for select to authenticated
  using (has_business_access(business_id));

-- Payouts are the highest-value action in the platform: approving one must
-- require a second factor. The m4 migration could not create this policy because
-- the table did not exist yet; it is created here, as that file anticipated.
drop policy if exists payouts_require_aal2 on payouts;
create policy payouts_require_aal2 on payouts
  as restrictive
  for all
  to authenticated
  using (session_is_aal2())
  with check (session_is_aal2());

comment on table ledger_entries is
  'Append-only money ledger. Balance = SUM(amount_kobo). Nothing updates or deletes an entry.';
comment on table platform_ledger_entries is
  'Platform-side income and costs per order. Gateway fee lives here, never in the business ledger (FR-031).';
comment on table webhook_events is
  'Idempotency record for provider webhooks: (provider, event_id) is UNIQUE (FR-028).';
