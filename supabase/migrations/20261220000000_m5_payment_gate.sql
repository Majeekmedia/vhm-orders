-- ============================================================================
-- M5 · Payment timing per business, and the kitchen gate (FR-020a, FR-020b, FR-020c)
-- ============================================================================
-- Decisions recorded 2026-12-13:
--
--   D1  The kitchen only sees PAID orders.
--   D2  Payment timing is per business: `before_kitchen` (default) or `at_completion`.
--   D3  Cash at the table is allowed, but only staff may record it.
--   D4  Several parties at one table each order and pay separately.
--
-- ## Why the gate lives in the database and not only in the board query
--
-- A board query that filters unpaid orders is a *display* rule. If that were the only
-- rule, any other caller — a staff order screen, a future API, a script — could accept an
-- unpaid order and the kitchen would cook against money never received. The rule belongs
-- where every writer passes through, so it is a trigger.
--
-- ## Why `at_completion` exists at all
--
-- A hotel bills at checkout; forcing payment before the kitchen starts would break that
-- business. The setting is per business because the right answer genuinely differs, and
-- `before_kitchen` is the default because it is the safer commercial position.
-- ============================================================================

do $$ begin
  create type payment_timing as enum ('before_kitchen', 'at_completion');
exception when duplicate_object then null; end $$;

alter table businesses
  add column if not exists payment_timing payment_timing not null default 'before_kitchen';

comment on column businesses.payment_timing is
  'When payment is taken. before_kitchen = the kitchen cannot accept an unpaid order (default, safest). at_completion = staff may serve first and take payment before closing the table.';

-- ── The gate ──────────────────────────────────────────────────────────────
-- Refuses the move into `accepted` while unpaid, when the business demands payment first.
--
-- Deliberately only `new → accepted` is gated. Rejection and cancellation must stay
-- available while unpaid — refusing an order is not fulfilment, and blocking it would trap
-- the order on the board forever.

create or replace function orders_enforce_payment_before_kitchen()
returns trigger
language plpgsql
as $$
declare
  timing payment_timing;
begin
  -- Only the transition into kitchen work is gated.
  if new.fulfilment_status = 'accepted' and old.fulfilment_status = 'new' then
    select payment_timing into timing
    from businesses
    where id = new.business_id;

    if timing = 'before_kitchen' and new.payment_status <> 'paid' then
      raise exception
        'This order has not been paid. Record the payment before the kitchen accepts it.'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists orders_enforce_payment_trg on orders;
create trigger orders_enforce_payment_trg
  before update of fulfilment_status on orders
  for each row execute function orders_enforce_payment_before_kitchen();

comment on function orders_enforce_payment_before_kitchen() is
  'FR-020a/FR-020b: refuses new -> accepted while unpaid when the business takes payment before the kitchen.';

-- ── Closing a table with unpaid orders ────────────────────────────────────
-- Under `at_completion` the table may be served first, so the natural next mistake is
-- closing the table while money is outstanding. That is refused: a closed table cannot be
-- reopened, and an unpaid closed table is money lost.

create or replace function order_sessions_refuse_unpaid_close()
returns trigger
language plpgsql
as $$
declare
  unpaid_count integer;
begin
  if new.status = 'closed' and old.status = 'open' then
    select count(*) into unpaid_count
    from orders
    where order_session_id = new.id
      and payment_status <> 'paid'
      and fulfilment_status not in ('rejected', 'cancelled');

    if unpaid_count > 0 then
      raise exception
        'This table has % unpaid order(s). Settle them before closing, or record why below.',
        unpaid_count
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists order_sessions_refuse_unpaid_close_trg on order_sessions;
create trigger order_sessions_refuse_unpaid_close_trg
  before update of status on order_sessions
  for each row execute function order_sessions_refuse_unpaid_close();

-- ── Closing with an explicit reason (FR-018) ──────────────────────────────
-- FR-018: "closing requires the bill settled, or records an explicit unpaid-closure
-- reason". The trigger above refuses a silent unpaid close; this column is the permitted
-- escape hatch, and the pair means an unpaid closure is always explained.

alter table order_sessions
  add column if not exists closure_reason text,
  add column if not exists closed_by uuid references auth.users (id) on delete set null;

do $$ begin
  alter table order_sessions
    add constraint order_sessions_closed_reason_consistent check (
      (status = 'closed' and closure_reason is not null)
      or (status = 'open' and closure_reason is null)
    );
exception when duplicate_object then null; end $$;

comment on column order_sessions.closure_reason is
  'Why the table was closed: settled, unpaid_staff_override, abandoned, or guest_left. Never null on a closed session (FR-018).';

/*
 * Redefine the unpaid-close guard so an explicit override reason allows it.
 *
 * Order matters: a silent unpaid close must fail, but a close with
 * `closure_reason = 'unpaid_staff_override'` must succeed — that is a manager accepting
 * responsibility, and the audit trail records who.
 */
create or replace function order_sessions_refuse_unpaid_close()
returns trigger
language plpgsql
as $$
declare
  unpaid_count integer;
begin
  if new.status = 'closed' and old.status = 'open' then
    select count(*) into unpaid_count
    from orders
    where order_session_id = new.id
      and payment_status <> 'paid'
      and fulfilment_status not in ('rejected', 'cancelled');

    if unpaid_count > 0 and new.closure_reason is distinct from 'unpaid_staff_override' then
      raise exception
        'This table has % unpaid order(s). Settle them, or close with an explicit unpaid reason.',
        unpaid_count
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

-- ── Backfill ──────────────────────────────────────────────────────────────
-- Existing sessions are open, so they need no closure reason. Existing orders keep their
-- payment status; nothing is retroactively marked paid.

update order_sessions
set closure_reason = 'settled'
where status = 'closed' and closure_reason is null;
