-- ============================================================================
-- Reject / cancel with a reason and a refund decision (FR-024)
-- ============================================================================
-- FR-024: "Rejection and cancellation require a reason from a configured list plus
-- optional free text. Cancelling an online-paid order requires a refund decision."
--
-- Today the board can reject an order, and the status event records only the word
-- "reject" — no reason. Two fields are missing on the order itself, because the
-- status-event reason is an audit note and not something a report can filter on:
--
--   cancellation_reason   the configured reason id chosen by staff
--   refund_decision       for a paid online order that is cancelled: 'refund' or
--                         'no_refund'. Null until a cancellation happens.
--
-- WHY A COLUMN RATHER THAN ONLY THE STATUS-EVENT REASON
--
--   The status event is append-only history; it is the right place for the audit
--   note. But "how many orders were cancelled because of X" is a report question, and
--   a report should not have to parse free text. A column is filterable and typed.
--
-- WHY 'no_refund' IS A VALUE AND NOT NULL
--
--   For a paid online order, a cancellation must SAY what happens to the money — a
--   blank means nobody decided, which is the failure FR-024 exists to prevent. Null
--   therefore means "no decision needed" (an unpaid or cash order), and the check
--   constraint keeps the two apart.
-- ============================================================================

alter table orders
  add column if not exists cancellation_reason text,
  add column if not exists refund_decision text;

comment on column orders.cancellation_reason is
  'The configured reason id staff chose when rejecting or cancelling (FR-024). Null until cancelled.';
comment on column orders.refund_decision is
  'For a paid online order that was cancelled: refund or no_refund (FR-024). Null means no refund decision was needed.';

do $$ begin
  alter table orders
    add constraint orders_refund_decision_shape check (
      refund_decision is null or refund_decision in ('refund', 'no_refund')
    );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table orders
    add constraint orders_cancellation_reason_len check (
      cancellation_reason is null or char_length(cancellation_reason) between 1 and 80
    );
exception when duplicate_object then null; end $$;

/*
 * A paid online order that has been rejected or cancelled must carry a refund decision.
 *
 * This is the rule the acceptance criterion names, enforced where every writer passes
 * through rather than only in the action — a future path that cancels an order must
 * still answer the money question. Cash orders are exempt: a cash order was never
 * charged, so there is nothing to refund.
 */
create or replace function orders_require_refund_decision()
returns trigger
language plpgsql
as $$
begin
  if new.fulfilment_status in ('rejected', 'cancelled')
     and new.payment_status in ('paid', 'partially_refunded')
     and new.payment_method = 'online'
     and new.refund_decision is null then
    raise exception
      'A paid online order must record a refund decision when it is rejected or cancelled.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists orders_require_refund_decision_trg on orders;
create trigger orders_require_refund_decision_trg
  before insert or update of fulfilment_status, payment_status on orders
  for each row execute function orders_require_refund_decision();
