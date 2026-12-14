-- ============================================================================
-- M5 · FR-017 — guests share a table, and each party's items stay attributable
-- ============================================================================
-- The requirement: when a scanned table already has an open bill, the new guest is offered
-- "join this table's bill" or "order separately", and the cashier must see both.
--
-- ## What already worked
--
-- One open `order_session` per service point, and `orders.order_session_id` already links
-- orders to it. So "the same table" was already modelled.
--
-- ## What was missing
--
-- Two things, and both matter:
--
--   1. **A shared bill needs a name.** Sitting in one order and sitting in two orders are
--      different commercial acts. On a shared bill the table pays once; separately, two
--      people pay twice. Without a field to record the choice, the cashier cannot tell
--      which is which when both orders look identical on the board.
--
--   2. **A guest needs to know which order is theirs.** "Join" means *append to an order
--      someone else opened*. The server must be willing to accept that, which means the
--      joiner needs a way to prove they were shown that order — otherwise a crafted
--      request could append items to any order in any business.
--
-- ## The design
--
--   `orders.guest_token`
--     A random token, generated when an order is created and returned to that guest only.
--     Joining requires it. It is not a session cookie and grants nothing beyond "may
--     append lines to this one open order", which is exactly the authority a diner who
--     scanned the table already has.
--
--   `orders.is_shared_bill`
--     True when the party chose to share. Purely informational for the cashier — it never
--     changes what is charged, only how the bill is presented.
--
-- ## Why a token rather than "anyone at the table may append"
--
-- Because "anyone at the table" is not verifiable from a QR scan: the QR is on the table,
-- so anyone who walks past can scan it. A guest who chose to open their own order should
-- not have their items appear on a stranger's bill merely because they left the tab open.
-- The token makes joining a deliberate act by someone who was shown the bill.
-- ============================================================================

alter table orders
  add column if not exists guest_token text,
  add column if not exists is_shared_bill boolean not null default false;

do $$ begin
  alter table orders
    add constraint orders_guest_token_shape check (
      guest_token is null or guest_token ~ '^[0-9a-f]{32}$'
    );
exception when duplicate_object then null; end $$;

create unique index if not exists orders_guest_token_key
  on orders (guest_token)
  where guest_token is not null;

comment on column orders.guest_token is
  'Random token returned to the guest who opened this order. Required to append lines when joining an open bill (FR-017).';
comment on column orders.is_shared_bill is
  'The party chose to share one bill. Presentation only; never affects what is charged.';

-- ── Which orders are joinable ─────────────────────────────────────────────
-- A guest may join an order that is still open and still unpaid. A completed or paid
-- order is closed business; appending to it would rewrite a settled bill.

create index if not exists orders_joinable_idx
  on orders (order_session_id, created_at)
  where guest_token is not null
    and fulfilment_status in ('new', 'accepted', 'preparing')
    and payment_status = 'unpaid';

-- ── Sessions gain a display label ─────────────────────────────────────────
-- The cashier sees "Table 7 · 2 separate bills" rather than two identical rows. Nullable
-- because a session with one order needs no qualifier.

alter table order_sessions
  add column if not exists attention_note text;

comment on column order_sessions.attention_note is
  'Free-text note for staff, e.g. why a table is being watched. Not shown to customers.';
