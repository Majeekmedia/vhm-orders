-- ============================================================================
-- Signup approval outbox (FR-005, FR-006)
-- ============================================================================
-- FR-006: "Rejecting records a reason and notifies the applicant."
--
-- There is no email provider configured yet, and the design is explicit about how
-- that is handled: "Email provider (TBC) | Invites, receipts, approvals | Written
-- to an outbox and retried". So the applicant notification is queued here rather
-- than sent inline.
--
-- WHY A TABLE AND NOT AN INLINE SEND
--
--   A rejection is a decision that has already been made; failing to reach the
--   applicant must not roll it back. Writing the notification to a row makes the
--   decision durable and the delivery retryable, independently.
--
-- WHAT IS AND IS NOT GUARANTEED
--
--   The row is queued. Delivery requires a provider to be configured and a worker
--   to drain the queue; until then the notification is recorded, not delivered.
--   That limitation is real and is recorded in the gap audit, not hidden.
--
-- WHY NO RLS INSERT POLICY
--
--   Only the server (service role) writes here, after a platform-admin action.
--   No policy for `authenticated` means the table cannot be written or read
--   directly from a browser session.
-- ============================================================================

create table if not exists email_outbox (
  id              uuid primary key default gen_random_uuid(),
  to_email        text not null,
  subject         text not null,
  body            text not null,
  -- What produced the email. Lets a worker, and later a report, tell approvals
  -- from receipts from invites without parsing the subject.
  template        text not null,
  -- Null for notifications not tied to a business (a rejected signup has none yet).
  business_id     uuid references businesses (id) on delete set null,
  signup_request_id uuid references signup_requests (id) on delete set null,
  status          text not null default 'queued',
  attempts        integer not null default 0,
  last_error      text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,

  constraint email_outbox_status_valid
    check (status in ('queued', 'sent', 'failed')),
  constraint email_outbox_to_email_shape
    check (char_length(to_email) between 3 and 254 and position('@' in to_email) > 1),
  constraint email_outbox_subject_len
    check (char_length(subject) between 1 and 300),
  constraint email_outbox_body_len
    check (char_length(body) between 1 and 20000),
  constraint email_outbox_template_len
    check (char_length(template) between 1 and 80),
  constraint email_outbox_attempts_non_negative
    check (attempts >= 0)
);

comment on table email_outbox is
  'Queued outbound email (FR-006 approvals, receipts, invites). Delivery needs a configured provider.';
comment on column email_outbox.template is
  'What produced the email, e.g. signup.rejected, signup.approved.';

create index if not exists email_outbox_queued_idx
  on email_outbox (created_at)
  where status = 'queued';

-- The business an approved request produced (FR-006). Null until approved, and
-- null again if that business were ever removed. Lets the console show the link
-- from a request to the business it created rather than leaving it to memory.
alter table signup_requests
  add column if not exists business_id uuid references businesses (id) on delete set null;

alter table email_outbox enable row level security;

drop policy if exists email_outbox_admin_read on email_outbox;
create policy email_outbox_admin_read on email_outbox
  for select to authenticated
  using (is_platform_admin());
