---
status: approved            # draft | approved
approved_by: Tekenah Preye Silas  
approved_at: 2026-12-11
project: VHM Orders
spec_version: 1
---

# Design — VHM Orders

> Answers *how*. Must agree with `requirements.md` and with
> `hosting-capability.md`. Record decisions and **why alternatives were
> rejected** — that is the part future-you will need most.

Derived from `requirements.md` (65 FRs), `hosting-capability.md` (Vercel +
Supabase + Paystack) and `.aidev/evidence/00-inspection.md` (no code exists yet).

## Components

| Component | Responsibility | Depends on |
|---|---|---|
| `middleware.ts` | Read `Host`, resolve subdomain → business slug, rewrite to the correct route group, reject unknown/suspended tenants, set tenant context server-side | cached businesses table, reserved-slug list |
| Tenant resolver (`lib/tenant.ts`) | Single source of truth for "which business is this request for". Resolved once per request | middleware |
| Auth guard (`lib/auth.ts`) | Supabase session read, refresh, redirect, role and venue-scope resolution | Supabase Auth |
| Policy layer (`lib/policy.ts`) | `can(actor, permission, target)` — the only place permission decisions are made | roles, role_permissions, business_members |
| Money module (`lib/money.ts`) | Integer-kobo arithmetic, breakdown, commission and reserve maths. Pure functions, no I/O | nothing |
| Catalogue service (`lib/catalogue.ts`) | Customer menu read (availability + venue price override), admin CRUD, stock gate | menu_*, venue_items |
| Order service (`lib/orders.ts`) | Create order, snapshot lines, enforce state machine, generate station tickets, idempotency | orders, order_items, order_tickets |
| Ledger service (`lib/ledger.ts`) | Append ledger entries, derive balances, enforce immutability. The only writer to `ledger_entries` | wallets, ledger_entries |
| Payment service (`lib/payments.ts`) | Initialise Paystack transaction, verify webhook signature, reconcile amount, mark paid exactly once | Paystack, payments, webhook_events |
| Payout service (`lib/payouts.ts`) | Eligibility check, Paystack transfer, reconciliation | Paystack, payouts, ledger |
| Board projector (`lib/board.ts`) | Read model: open tickets grouped by station, ordered by age | order_tickets |
| Realtime client (`components/realtime.tsx`) | Supabase Realtime subscription, reconnect, polling fallback | Supabase Realtime |
| Push service (`lib/push.ts`, `public/sw.js`) | Web push to staff devices, best-effort only | push service, service worker |
| Offline queue (`lib/offline-queue.ts`) | IndexedDB outbox for staff writes, replayed with idempotency keys | IndexedDB |
| Theme engine (`components/theme.tsx`) | Branding → CSS custom properties. No arbitrary CSS injection | businesses.branding |
| Platform console (`app/(platform)/**`) | Provisioning, commission overrides, payouts, signups, audit | all of the above |
| Report queries (`lib/reports.ts`) | Aggregations for owner, staff and platform dashboards | orders, ledger_entries |

**Why this shape.** Three boundaries are load-bearing; everything else hangs off
them.

1. **Tenant resolution happens once, in middleware**, and travels as a
   server-set value. If a page could derive the tenant from a URL parameter, a
   crafted request could reach the wrong business.
2. **Every money mutation goes through `lib/ledger.ts`.** No feature writes a
   balance; balances are derived. This is what makes AC-004 testable.
3. **Every permission decision goes through `lib/policy.ts`** — not middleware
   alone, not a hidden button. Hiding a button is presentation; the policy call
   is the control.

## Data flow

### A. Customer orders and pays online (AC-001)

```mermaid
sequenceDiagram
    participant C as Customer phone
    participant M as middleware
    participant P as Page / Server Action
    participant DB as Postgres
    participant PS as Paystack
    participant WH as Webhook handler
    participant L as Ledger service

    C->>M: GET zema.order.vhm.ng/t/<venueQrToken>
    M->>M: host → slug "joes" → business_id
    M->>P: rewrite with tenant context
    P->>DB: venue open? (and, if it asks, which table?)
    P-->>C: menu with venue prices applied (+ table prompt when the venue asks)
    C->>P: submit cart ids + qty + name + phone + table + idempotencyKey
    P->>P: recompute every price from the database
    P->>DB: INSERT order(pending_payment) + item snapshots + tickets
    P->>PS: initialise transaction
    P-->>C: redirect to Paystack
    PS->>WH: webhook (signed)
    WH->>WH: verify HMAC over raw body
    WH->>DB: INSERT webhook_events(event_id UNIQUE) — duplicate is a no-op
    WH->>WH: reconcile amount, currency, reference
    WH->>DB: payment_status = paid (guarded conditional update)
    WH->>L: append order_payment, gateway_fee, commission, reserve
    WH-->>PS: 200
    C->>P: GET /order/<reference>
    P-->>C: live status via Realtime
```

| Concern | Runs where | Trust basis |
|---|---|---|
| Tenant identification | middleware | `Host` header, resolved server-side |
| Price and total calculation | server only | database values; client sends ids and quantities only |
| Stock gate | server, inside the order transaction | `SELECT … FOR UPDATE` on the stock row |
| Payment confirmation | server, webhook only | HMAC signature over the raw body |
| Idempotency | database constraint | `orders.idempotency_key`, `webhook_events.event_id` |
| Permission check | server, per route and per action | `policy.can(...)` |

The client never sends a price, a total, a commission figure, a status or a
`business_id`. Anything the client sends is a claim to be validated.

### B. Staff board receives an order (AC-006)

```mermaid
sequenceDiagram
    participant W as Waiter phone
    participant SA as Server Action
    participant DB as Postgres
    participant RT as Supabase Realtime
    participant K as Kitchen tablet
    participant PU as Push service

    W->>SA: accept order
    SA->>SA: policy.can(order.accept, venue)
    SA->>DB: guarded status update + ticket split
    DB->>RT: row change published
    RT->>K: ticket appears on station board
    SA->>PU: push to devices subscribed to that station
    Note over K: if the socket drops, poll every 10s<br/>and show a reconnecting banner
```

### C. Payout

```mermaid
sequenceDiagram
    participant O as Owner
    participant SA as Server Action
    participant L as Ledger service
    participant PS as Paystack

    O->>SA: request payout
    SA->>L: available = settled credits − debits − reserve held
    SA->>SA: ≥ ₦5,000? no dispute? verified bank?
    SA->>DB: payouts row (requested) + ledger hold
    SA->>PS: transfer with payout id as idempotency key
    PS-->>SA: transfer reference
    SA->>L: append payout entry on success, release hold on failure
```

## Routes

Host-based routing, resolved in `middleware.ts`. The tenant is the subdomain of
`order.vhm.ng`, not of `vhm.ng` itself.

**Why a namespace rather than bare subdomains.** `community.vhm.ng` already hosts
the property platform. Putting tenants directly under `*.vhm.ng` would make
`community` a permanently reserved slug and risk colliding with any future VHM
product. `*.order.vhm.ng` gives the orders platform its own namespace, so the
first-level namespace stays free.

| Host / path | Method | Auth | Role | Purpose |
|---|---|---|---|---|
| `www.vhm.ng/` | GET | public | — | Platform landing page (FR-005) |
| `www…/request` | POST | public, rate limited, honeypot | — | Signup request |
| `admin.order.vhm.ng/` | GET | session + MFA | Super Admin | Platform dashboard (FR-060) |
| `app…/businesses` | GET/POST | session | Super Admin | List, provision (FR-001) |
| `app…/businesses/[id]` | GET/PATCH | session | Super Admin | Detail, suspend, commission override (FR-003, FR-061) |
| `app…/requests` | GET/PATCH | session | Super Admin | Approve or reject signups (FR-006) |
| `app…/payouts` | GET/POST | session | Super Admin | Review and execute payouts (FR-033) |
| `app…/audit` | GET | session | Super Admin | Audit log (FR-062) |
| `<slug>…/` | GET | public | — | Storefront and menu (FR-007, FR-008) |
| `<slug>…/t/[qrToken]` | GET | public | — | Venue QR entry: open the venue menu, ask which table when the venue asks (FR-015, FR-020d) |
| `<slug>…/v/[venueSlug]` | GET | public | — | Venue page: shop window + "Start an order" hand-off to the venue QR (FR-009a) |
| `<slug>…/cart` | GET/POST | public | — | Server-validated cart |
| `<slug>…/checkout` | POST | public | — | Create order, redirect to Paystack (FR-022) |
| `<slug>…/order/[reference]` | GET | public by unguessable reference | — | Live order status (FR-063) |
| `<slug>…/book/[resourceSlug]` | GET/POST | public | — | Court or room slot booking (FR-051) |
| `<slug>…/account` | GET | session | Customer | Order history, loyalty (FR-054) |
| `<slug>…/staff` | GET | session | any staff | Redirect to the role's home board |
| `<slug>…/staff/board/[station]` | GET | session | Waiter, Kitchen, Cashier | Station board (FR-038) |
| `<slug>…/staff/orders/[id]` | GET/PATCH | session | Waiter, Cashier, Kitchen | Transitions (FR-020–FR-024) |
| `<slug>…/staff/points` | GET/POST | session | Waiter, Front Desk | Activate and close points and sessions (FR-016, FR-018) |
| `<slug>…/staff/tasks` | GET/PATCH | session | any staff | Checklists and assigned tasks (FR-045–FR-047) |
| `<slug>…/staff/bookings` | GET/POST | session | Front Desk | Booking calendar (FR-053) |
| `<slug>…/manage` | GET | session | Manager and above | Owner dashboard (FR-057) |
| `<slug>…/manage/venues` | CRUD | session | Manager and above | Venues, service points |
| `<slug>…/manage/menu` | CRUD | session | Manager and above | Catalogue, variants, modifiers, per-venue price (FR-010–FR-013) |
| `<slug>…/manage/branding` | GET/PATCH | session | Owner | Theme, preview, publish (FR-007) |
| `<slug>…/manage/staff` | CRUD | session | Manager and above | Staff, invites, venue assignment (FR-042, FR-043) |
| `<slug>…/manage/roles` | CRUD | session | Owner | Custom roles (FR-041) |
| `<slug>…/manage/stock` | GET/PATCH | session | Manager and above | Levels, adjustments, usage (FR-048–FR-050) |
| `<slug>…/manage/reports` | GET | session | Manager and above | Sales, cash vs online, staff activity (FR-057–FR-059) |
| `<slug>…/manage/wallet` | GET/POST | session | Owner | Balance, ledger, payout request (FR-029–FR-036) |
| `/api/webhooks/paystack` | POST | HMAC signature | — | Payment confirmation (FR-027, FR-028) |
| `/api/push/subscribe` | POST | session | staff or customer | Register a push subscription |

**Rules.**

- `app` and `www` are reserved slugs (FR-002), so no tenant can collide with the
  platform console.
- An unknown subdomain returns 404. **No fallback to a default tenant** — a silent
  fallback is exactly how cross-tenant leaks happen.
- A suspended business returns "not accepting orders" on every public route and
  closes staff routes, while retaining all data (FR-003).
- `/order/[reference]` uses a 128-bit random reference, not a sequential id, so it
  cannot be enumerated.

## Data model

Postgres on Supabase. Every money column is `BIGINT` **kobo**. Every
business-owned table carries `business_id` and is additionally protected by RLS.

```
-- Identity ---------------------------------------------------------------
auth.users                    -- managed by Supabase (email, password hash)
platform_admins(id, user_id→auth.users, name, created_at)

-- Tenancy ----------------------------------------------------------------
businesses(id, slug UNIQUE, name, currency CHAR(3) DEFAULT 'NGN',
           status ENUM(active,suspended,pending), timezone,
           commission_override JSONB NULL, reserve_pct_bps INT DEFAULT 0,
           payout_min_kobo BIGINT DEFAULT 500000,
           branding JSONB, published_theme JSONB, theme_version INT, created_at)

business_members(id, business_id→businesses, user_id→auth.users,
                 role_id→roles, display_name, phone,
                 status ENUM(invited,active,disabled), is_owner BOOL, created_at,
                 UNIQUE(business_id, user_id))

roles(id, business_id, name, is_preset BOOL, created_at,
      UNIQUE(business_id, name))
role_permissions(role_id→roles, permission TEXT, PRIMARY KEY(role_id, permission))

-- Client decision 2026-12-24: staff are assigned to a preparation station, and the
-- owner may add/remove a permission for ONE person without touching their role.
member_stations(business_id, user_id, station_id, PRIMARY KEY(business_id, user_id, station_id))
member_permission_overrides(business_id, user_id, permission, granted BOOL,
                            PRIMARY KEY(business_id, user_id, permission))

-- Venues and service points ----------------------------------------------
-- Client decision 2026-12-24: the QR belongs to the VENUE, not the table.
venues(id, business_id, name, kind ENUM(restaurant,bar,hotel,court),
       timezone, opening_hours JSONB, is_active, theme_override JSONB,
       ask_table_on_scan BOOL, qr_token UNIQUE, sort_order)

service_points(id, venue_id→venues, kind ENUM(table,room,court,counter),
               label, qr_token UNIQUE /* legacy: a sticker printed before 2026-12-24 */,
               status ENUM(inactive,active), capacity INT, sort_order)

-- A station is where an order line is prepared (Bar, Kitchen, ...). The board filters
-- to the actor's stations when they hold `order.read.station`.
stations(id, business_id, name, slug, sort_order, is_active, UNIQUE(business_id, slug))

-- Catalogue --------------------------------------------------------------
menu_categories(id, business_id, name, sort_order, default_station, status)
menu_items(id, business_id, category_id→menu_categories, name, description,
           base_price_kobo BIGINT, station, image_path, status,
           track_stock BOOL, stock_qty INT, low_stock_threshold INT, sort_order)
menu_variants(id, item_id→menu_items, name, price_delta_kobo BIGINT,
              is_default BOOL, sort_order)
modifier_groups(id, business_id, name, min_select INT, max_select INT, required BOOL)
modifiers(id, group_id→modifier_groups, name, price_delta_kobo BIGINT, sort_order)
item_modifier_groups(item_id→menu_items, group_id→modifier_groups,
                     PRIMARY KEY(item_id, group_id))
venue_items(venue_id, item_id, is_available BOOL, price_override_kobo BIGINT NULL,
            PRIMARY KEY(venue_id, item_id))

-- Selling ----------------------------------------------------------------
order_sessions(id, service_point_id→service_points, status ENUM(open,closed),
               opened_by→business_members, opened_at, closed_at,
               attention_reason TEXT NULL, last_activity_at)
  -- partial UNIQUE(service_point_id) WHERE status='open'

orders(id, business_id, venue_id, service_point_id, order_session_id,
       reference UNIQUE, channel ENUM(customer_qr,customer_link,staff),
       fulfilment_status ENUM(new,accepted,preparing,ready,served,completed,
                             rejected,cancelled),
       payment_status ENUM(unpaid,pending_payment,paid,partially_refunded,refunded),
       payment_method ENUM(online,cash) NULL,
       customer_id→customers NULL, customer_name, customer_phone, customer_email,
       subtotal_kobo, discount_kobo, tax_kobo, service_charge_kobo,
       delivery_fee_kobo, total_kobo, commissionable_kobo,
       idempotency_key UNIQUE, notes, created_by NULL, created_at)

order_items(id, order_id→orders, item_id NULL, name_snapshot, unit_price_kobo,
            qty, variant_snapshot JSONB, modifiers_snapshot JSONB,
            line_total_kobo, station, notes)
order_tickets(id, order_id→orders, station,
              status ENUM(queued,accepted,preparing,ready,served,cancelled),
              accepted_by, accepted_at, ready_at)
order_status_events(id, order_id, track ENUM(fulfilment,payment),
                    from_status, to_status, actor, reason, created_at)

-- Money ------------------------------------------------------------------
payments(id, order_id→orders, provider, provider_ref UNIQUE, amount_kobo,
         currency, status, verified_at, gateway_fee_kobo NULL)
webhook_events(id, provider, event_id UNIQUE, payload_hash,
               received_at, processed_at)
wallets(id, business_id UNIQUE, currency, cached_balance_kobo BIGINT DEFAULT 0)
  -- cached_balance_kobo is a CACHE for fast reads. Never the authority.
  -- lib/ledger.ts recomputes SUM(ledger_entries.amount_kobo) on demand and a
  -- nightly job asserts the cache matches. See "Decided: append-only ledger".
ledger_entries(id, wallet_id→wallets, business_id, order_id NULL, payout_id NULL,
               type ENUM(order_payment,gateway_fee,commission,reserve_hold,
                         reserve_release,refund,payout,payout_reversal,adjustment),
               amount_kobo BIGINT,        -- SIGNED: credit +, debit −
               balance_after_kobo BIGINT, -- audit readability only
               memo, reference UNIQUE, created_at)
payouts(id, business_id, amount_kobo,
        status ENUM(requested,approved,processing,paid,failed,cancelled),
        bank_account_id, requested_by, approved_by, provider_ref,
        failure_reason, requested_at, processed_at)
bank_accounts(id, business_id, bank_code, account_number_masked,
              recipient_code, is_default)

-- Bookings ---------------------------------------------------------------
resources(id, venue_id, name, slot_minutes, open_time, close_time,
          peak_price_kobo, offpeak_price_kobo, peak_windows JSONB, status)
bookings(id, business_id, resource_id→resources, customer_name, customer_phone,
         starts_at, ends_at, status ENUM(held,confirmed,cancelled,no_show),
         amount_kobo, order_id NULL, created_at)
  -- EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at,ends_at) WITH &&)
  --   WHERE status IN ('held','confirmed')

-- Operations -------------------------------------------------------------
stock_adjustments(id, item_id→menu_items, delta INT, reason, actor, created_at)
shifts(id, business_id, venue_id, staff_id, starts_at, ends_at)
checklists(id, business_id, venue_id, name, recurrence, status)
checklist_items(id, checklist_id, title, instructions, sort_order)
checklist_completions(id, checklist_item_id, staff_id, shift_date,
                      completed_at, UNIQUE(checklist_item_id, shift_date))
tasks(id, business_id, venue_id, title, instructions, assigned_to, due_at,
      status, completed_at, created_by)

-- Customers and marketing ------------------------------------------------
customers(id, business_id, user_id NULL, name, phone, email, loyalty_points,
          UNIQUE(business_id, phone))
discount_codes(id, business_id, code, type, value, min_order_kobo, max_uses,
               uses, expires_at, scope, UNIQUE(business_id, code))

-- Platform ---------------------------------------------------------------
signup_requests(id, business_name, contact_name, email, phone, business_type,
                venue_count, status, decided_by, reason, created_at)
audit_log(id, actor_id, business_id NULL, action, entity, entity_id,
          before JSONB, after JSONB, ip, correlation_id, created_at)
push_subscriptions(id, user_id, endpoint UNIQUE, keys JSONB, station NULL,
                   created_at)
```

**Rules that must hold:**

- **Money is `BIGINT` kobo.** No `NUMERIC`, no `FLOAT`, no `DOUBLE` — nothing that
  can hold a fraction of a kobo. Enforced by a schema lint test (NFR-004).
- **Snapshots are immutable.** `name_snapshot`, `unit_price_kobo`,
  `variant_snapshot` and `modifiers_snapshot` are copied at order creation, so a
  later menu edit cannot rewrite an old receipt.
- **`ledger_entries` is append-only.** RLS denies `UPDATE` and `DELETE` to all
  roles including the service role; corrections are new compensating entries.
  AC-004 depends on this.
- **Wallet balance is derived, not stored as truth.** `wallets` holds identity and
  `cached_balance_kobo` for fast reads only. Balance is the sum of ledger entries;
  reserve held is the sum of `reserve_hold` entries not yet released.
  `lib/ledger.ts` recomputes the sum on demand, and a nightly job asserts the cache
  matches the derived value and rebuilds it if not. **If the cache and the ledger
  ever disagree, the ledger wins** — always, without discussion.
- **`orders.idempotency_key` and `webhook_events.event_id` are the duplicate
  guards** (FR-026, FR-028), enforced by the database rather than by application
  logic.
- **One open session per service point**, enforced by a partial unique index, so
  two staff cannot open the same table twice. A venue-level order (no table chosen)
  has no session at all - a session is a table's bill, and there is no table.
- **Double booking is impossible** via `EXCLUDE USING gist` on the time range
  (FR-052) — a database constraint, not a check-then-insert race.
- **Deletion behaviour is deliberate.** Menu items are archived via `status`,
  never deleted, because orders reference them. Businesses are suspended, never
  deleted. Only `signup_requests` may be hard-deleted, and only by super admin.
- **Stock is decremented inside the order transaction** with `SELECT … FOR UPDATE`
  on the item row, so two concurrent orders cannot both take the last portion.

## Authentication

- **Mechanism:** Supabase Auth (GoTrue). Email + password for owners and staff;
  magic-link invites for new staff. Customers are guest by default and may claim
  an account after ordering.
- **Password hashing:** delegated to Supabase Auth (bcrypt). The application never
  sees or stores a password hash, which removes an entire class of mistake.
- **Session handling:** short-lived access token plus refresh token, held in
  **HttpOnly, Secure, SameSite=Lax** cookies and rotated on refresh by the Supabase
  SSR client. No token in `localStorage` — that would turn any XSS into a full
  account takeover.
- **Reset token lifetime:** 1 hour, single use, invalidated on use and on password
  change. The response never reveals whether an email exists.
- **Cookie flags:** `Secure`, `HttpOnly`, `SameSite=Lax`. Lax is required so the
  Paystack redirect back to the site carries the session.
- **MFA:** available to owners, **required** for platform super admin — a
  compromised super admin is a platform-wide breach.
- **Guest ordering requires no auth at all.** The venue QR token plus an open venue
  is the authorisation to place an order. Forcing sign-in at a table kills
  conversion, and the requirements chose guest-first explicitly.
- **Rate limits:** sign-in 10 per 15 min per IP+email; password reset 3 per hour
  per email; order creation 10 per 10 min per service point; the webhook route is
  unthrottled but signature-gated.

## Authorisation

**Enforcement point.** `lib/policy.ts`, called at the top of every route handler
and every server action:

```ts
can(actor: Actor, permission: Permission, target?: Resource): boolean
```

`Actor` is built server-side from the session and holds
`{ userId, businessId, roleId, permissions: Set<string>, venueIds: Set<string>,
isOwner, isPlatformAdmin }`. It is **never** constructed from request input.

| Layer | Purpose | What it is *not* |
|---|---|---|
| `middleware.ts` | Tenant resolution, auth redirect, coarse gate | not the object-level check |
| `lib/policy.ts` | The real control: permission + tenant + venue scope | not presentation |
| Postgres RLS | Defence in depth against a missed `WHERE business_id` | not the primary control |
| UI conditionals | Affordance only | **never** a control |

**Three checks every protected operation performs, in this order:**

1. **Tenant** — `resource.business_id === actor.businessId`? Missing → 404, not
   403, so the existence of another tenant's record is not disclosed (AC-002).
2. **Permission** — does the role hold it? Missing → 403.
3. **Scope** — if venue-scoped, is `resource.venue_id` in `actor.venueIds`?
   Missing → 403 (FR-042).

**Role → permission matrix location:** `roles` and `role_permissions` in the
database. The six presets are seeded per business from a constant in
`lib/permissions.ts`, where every key is declared with a description, so the
checkbox UI and the server check cannot drift apart.

**Permission set (v1):**

```
business.manage            business.branding.publish   venue.manage
service_point.activate     menu.read                   menu.edit
order.read.venue           order.read.all              order.accept
order.reject               order.prepare               order.ready
order.serve                order.cancel                order.create.staff
payment.record_cash        payment.refund              session.open
session.close              staff.manage                role.manage
stock.read                 stock.adjust                booking.read
booking.manage             task.assign                 task.complete
report.sales               report.staff                wallet.view
payout.request             checklist.manage            customer.read
discount.manage
```

**Object-level checks (can customer A read order B?).** An order's public
reference is a 128-bit random token; `/order/[reference]` authorises on possession
of the reference **and** a matching tenant. A signed-in customer may read only
orders where `orders.customer_id = actor.customerId`. No endpoint lists orders by
table or by phone number without a staff permission.

**Direct-URL and API test plan** (release blocker, NFR-002 and NFR-003):

- Signed in as a bar-scoped waiter, request a restaurant order by id → 404.
- Signed in as business A's manager, request business B's wallet by id → 404.
- Call every management route with a role lacking the permission → 403, never a
  rendered page.
- Assert no 403 or 404 response body contains any field from the target record.
- Automated: a matrix test iterates every permission × every protected route and
  asserts the expected status. The cross-tenant suite must report **zero** leaks.

## External services

| Service | Purpose | Trust model | Failure behaviour |
|---|---|---|---|
| **Paystack** | Initialise transactions, verify webhooks, create transfers | Webhook trusted only after HMAC-SHA512 over the raw body; amount, currency and reference reconciled against our own order before any state change | Online payment disabled with a banner; cash and staff orders continue; payments reconcile on retry |
| **Supabase Auth** | Identity, sessions, invites | Our server is the only consumer; RLS uses JWT claims | Sign-in unavailable → explicit error page; live sessions continue until expiry |
| **Supabase Postgres** | System of record | Accessed server-side; service-role key never sent to the browser | Platform unavailable → status page; no partial writes because everything is transactional |
| **Supabase Realtime** | Board and status updates | Read-only subscription to rows the user may already see, enforced by RLS | Degrades to 10-second polling with a visible reconnecting banner |
| **Supabase Storage** | Menu images and logos | Public read for published assets; signed URLs for private | Images fail → layout must not break; text fallback |
| **Email provider (TBC)** | Invites, receipts, approvals | Key held server-side only | Written to an outbox and retried; the invite link is also shown to the manager to share manually |
| **Web push service** | Staff alerts, customer updates | VAPID keys; subscription stored per device | **Best effort only** — boards and status pages work without it (FR-064) |

**Secrets.** The Paystack secret key, the Supabase service-role key and the VAPID
private key exist only in server-side environment variables. The browser receives
only public keys. A build-time check fails the build if a service-role key appears
in any client bundle.

## Failure handling

| Scenario | Expected behaviour |
|---|---|
| Item goes out of stock between cart and checkout | Order refused inside the transaction, naming the item; no charge; cart preserved |
| Paystack initialise times out | Order stays `pending_payment`; customer sees retry; retry reuses the idempotency key so no duplicate order |
| Browser closed after the Paystack redirect | The webhook still confirms; the status link works if the customer returns |
| Webhook arrives twice or three times | `webhook_events.event_id` UNIQUE makes every repeat a no-op; three replays credit once (NFR-005) |
| Webhook amount ≠ order total | Payment quarantined as `mismatched`, order stays unpaid, alert raised — never auto-accepted |
| Webhook arrives before the order row commits | Retried with backoff; reconciles within the retry window |
| Customer tampers with an order id in the URL | 404 for other tenants and for a bad reference, with no field leakage |
| Staff device loses network mid-service | Cache serves the board read-only; actions queue in IndexedDB with idempotency keys; a banner states actions are pending; replay is rejected by the server for any illegal transition (FR-065) |
| Two staff accept the same order | Guarded conditional update; the loser sees "already accepted by X" and the board refreshes |
| Two customers book the same court slot | The `EXCLUDE` constraint rejects the second insert; the UI re-renders available slots |
| Reserve release job does not run | Nothing over-credits — the release entry simply has not been written; available balance is understated, never overstated |
| Payout fails at the provider | Payout marked `failed` with a reason; the hold is released by a compensating entry; the owner is notified |
| Chargeback after payout | Reserve absorbs it; if insufficient, the balance goes negative and payouts are blocked until recovered. The negative balance is shown, not hidden |
| Node runtime mismatch on deploy | CI fails loudly; no green deploy on an unsupported runtime |
| Migration fails mid-deploy | Deploy blocked; migrations are expand-first so the previous app version still runs |
| Email provider down | Outbox retries; invite link shown to the manager for manual sharing |
| Timezone boundary at midnight | Timestamps stored `timestamptz` in UTC; each venue has a timezone; "today" in reports is computed in the venue's zone, never the server's |

## Logging and observability

- **Logged:** every ledger entry (type, amount, reference), every auth failure,
  every permission denial (actor, permission, target), every state transition via
  `order_status_events`, every webhook with its reconciliation outcome, every
  payout attempt. All carry a `correlation_id` so one order is traceable end to
  end (NFR-010).
- **Never logged:** passwords, tokens, card data (we never receive it), the
  Paystack secret key, or a full customer phone number (masked to last four).
- **Where:** structured JSON to Vercel logs, plus `audit_log` in the database for
  anything a human might have to explain to a business owner.
- **Retention:** Vercel logs 30 days; `audit_log` for the life of the business
  because it is financial context.
- **Investigating a failed payment:** `payments.provider_ref` → `webhook_events`
  for that reference → `ledger_entries` by `order_id`. No webhook means the fault
  is upstream; a `mismatched` webhook means an amount reconciliation problem.

## Visual design

> **Status: decided 2026-12-14. Not yet implemented.** No state in `requirements.md`
> specified appearance, and no milestone owned it — so the console has been built with
> inline styles and the system font stack. This section records the decisions so they are
> not lost, and `milestones.md` M5.5 is the work that applies them.

### Two surfaces, not one palette

The platform has **two audiences with opposite needs**, and one design system cannot serve
both well. They share tokens; they do not share density.

| Surface | Audience | Wants | Density |
|---|---|---|---|
| **Customer menu** (`/<slug>/t/<token>`) | A guest, standing, one hand | Appetite, trust in the business's brand | **Looser** — large tap targets, photography, generous spacing |
| **Staff console** (`/console/**`) | A waiter or owner, rushed, mid-service | Scannability under pressure, dense data, no decoration | **Tighter** — compact rows, tabular numbers, minimal padding |
| **Platform admin** (`/admin/**`) | VHM, infrequent | Sameness as the console | Inherits console |

The customer surface therefore uses **each business's own colours** as its primary palette
(FR-007) and only its *typography and spacing* come from our system. Our brand colours are
used on the console and admin, where consistency beats expressiveness.

### Tokens — staff console and platform admin

| Role | Token | Value | Note |
|---|---|---|---|
| Primary | `--primary` | `#0F172A` | Dark navy. Already the accent used across `/console`. |
| On primary | `--on-primary` | `#FFFFFF` | |
| Secondary | `--secondary` | `#334155` | Slate. Secondary text and metadata. |
| Accent / CTA | `--accent` | `#0369A1` | Blue. Reserve for the one primary action per view. |
| Background | `--bg` | `#F8FAFC` | Off-white. Already used on `/console`. |
| Surface | `--card` | `#FFFFFF` | |
| Muted surface | `--muted` | `#E8ECF1` | Section headers, table zebra. |
| Muted text | `--muted-fg` | `#475569` | |
| Border | `--border` | `#E2E8F0` | |
| Destructive | `--destructive` | `#DC2626` | Reject, delete, unpaid. |
| Focus ring | `--ring` | `#0F172A` | 3–4 px, always visible on keyboard focus. |

**Why this palette and not a new one.** The console is *already* using these values inline
(`#0f172a` headings, `#f8fafc` backgrounds, `#1d4ed8` links, `#e2e8f0` borders). Promoting
the existing colours to tokens makes the polish work a refactor rather than a restyle, and
means every screen stays recognisably the same product throughout. a new palette would make
every screenshot stale for no gain.

### Tokens — customer menu surface

The base palette comes from the design-system generator for **Restaurant/Food Service** and
is the one previously fetched and *not recorded* — recorded now so it is not lost again:

| Role | Value | Note |
|---|---|---|
| Primary | `#DC2626` | Appetising red. **Overridden per business** by its published theme (FR-007). |
| Accent | `#A16207` | Warm gold. Accent adjusted from `#CA8A04` for contrast. |
| Neutral dark | `#450A0A` | Warm near-black for body text on the menu. |
| Background | `#FEF2F2` | Only before a business publishes a theme; a business's own background wins after. |

### Typography

| Surface | Heading | Body | Why |
|---|---|---|---|
| **Console / admin** | **Plus Jakarta Sans** 600–700 | **Plus Jakarta Sans** 400 | One geometric family, built for B2B dashboards. Legible at 13–14 px, which is where a dense table lives. |
| **Customer menu** | **Playfair Display SC** 400–700 | **Karla** 300–700 | Playfair reads as hospitality; Karla stays legible on a cheap phone in sunlight. |

Money and quantities use `font-variant-numeric: tabular-nums` so figures in a column align
digit-for-digit. This is not optional: a mis-aligned ₦ column is what makes an interface look
amateur.

**Font loading.** Two families per surface, both from Google Fonts via `next/font` (self-hosted
at build, no runtime request — NFR-001 is a 1.5 s TTFB on Fast 3G). `display: swap`. Do not use
`@import` in a stylesheet in production.

### Customer account area redesign (2026-12-31, `/account/**`)

The signed-in account area now wears the same identity as the two consoles — deep
forest-green band, emerald, off-white page, navy ink — **scoped to `.vhm-account`** in a
new `app/account/account.css`.

**The storefront is NOT this surface.** `/<slug>` and `/t/**` are the white-label customer
menu (each business's own published theme, FR-007); they were left untouched. This slice
styles only `/account`, `/account/orders`, `/account/orders/[id]`, `/account/details` and
`/account/guest-orders`.

- **Token mirror, not a global edit.** The account pages render shared
  `@/components/ui` primitives whose tokens come from `globals.css`. Editing `globals.css`
  would move the white-label storefront and the admin console, so the console palette is
  **re-pointed on `.vhm-account` only**. Probe: zero `vhu-*` classes and no `.vhm-account`
  wrapper on `/zema` and `/console`.
- **`account-ui.ts` deleted** (127 lines of inline style objects, zero consumers).
  Inline styles across the 11 changed files fell **125 → 34**.
- **Same shell shape**: green band with crest, Sign out (POST), eyebrow, H1, subtitle,
  signed-in email, tabs on desktop and a fixed bottom tab bar on a phone.
- **Public auth pages were deliberately left alone** — `/account/signin`, signup and verify
  use the shared `app/auth-shell.tsx` (also `/login`, `/signup`, `/forgot-password`), a
  different surface that a restyle here must not drag along.

Record: `.aidev/evidence/M5.5-customer-account-redesign-verification.md`.

### Platform admin console redesign (2026-12-31, `/admin`)

The platform admin console now wears the same visual identity as the owner and staff
console — deep forest green band, emerald action, off-white page, navy ink — so the
platform reads as one product. **Scoped to `.vhm-admin`** via a new `app/admin/admin.css`
(not `:root`, not `.vhm-console`), so the owner/staff console and the customer storefront
are untouched (verified: zero `vha-*` classes on either surface).

- **A new persistent admin nav** in the shell — Console · Payouts · New business, marked
  with `aria-current`. Previously Payouts/New business were reachable only from buttons
  inside the dashboard body, and each page had to remember a "Back to console" pill.
- **Admin keeps its own density**: smaller cards, tighter type, data-first.
- **`admin-ui.ts` deleted.** All 168 inline style objects became `.vha-*` classes (32 inline
  styles remain for one-off layout). Hardcoded hex colours fell to 2.
- **44px touch minimum** on every `.vha-btn` / `.vha-pill` (5 header pills measured 36px in
  the first pass and were raised).
- **One colour fix on the way**: the disabled delete-confirm button was white text on
  `#e5c4c0` — measured **1.62:1**, a label nobody can read. Now danger text on the danger
  tint (6.05:1) with no opacity.

Record: `.aidev/evidence/M5.5-admin-console-redesign-verification.md`. **Customer
dashboard still untouched.**

### Staff console redesign (2026-12-31, order board / take an order / tasks)

The screens a **shift worker** opens were restyled on top of the owner token set, with a
**deliberately different job**. An owner reads a dashboard; a waiter or cook is standing,
one-handed, mid-service, with the phone at arm's length. So:

- **A separate `.vhs-*` class layer** in `app/console/console.css` (same `.vhm-console`
  scope, new prefix) — the two surfaces can be tuned without touching each other.
- **Denser chrome, 44px touch minimum preserved.** Every staff button, the tick control
  and the steppers clear 44px (measured). `.vhs-btn-sm` is small in text, not hit area.
- **The NEW ticket is unmistakable** (FR-038): 2px `#d97706` border, warning-tinted
  surface, solid `#b45309` badge — not a subtle shadow.
- **Colour never carries meaning alone**: live/offline, paid/waiting and done/not-done
  each carry a word as well as a colour.

Inline `style={{}}` blocks in those files fell **168 → 40**, and hardcoded hex colours
**20 → 0**. Record: `.aidev/evidence/M5.5-staff-console-redesign-verification.md`.
**Admin and Customer dashboards remain untouched.**

**Two defects found while restyling (fixed, not shipped):**

1. `nobodyOnShift` was never passed to `OrderCard` — the FR-044 "Nobody is on shift for
   this venue" warning was unreachable. Now computed via `nobodyOnShiftFor(order)` from
   the same `staffing` array the on-shift banner reads.
2. `className="console-top-links"` on the orders page was an orphan class (defined
   nowhere), left over from an earlier navigation change.

### Owner console redesign (2026-12-28, `/console` only)

The owner dashboard was restyled from a flat list of text cards into a commercial-SaaS
layout. **Scoped to `/console`** — the brand palette in `globals.css` is unchanged, so
`/admin` and the customer surfaces are untouched.

**Where the tokens live.** `app/console/console.css`, imported by `app/console/layout.tsx`
and bound to the `.vhm-console` wrapper the layout renders — *not* `:root`. A page outside
`/console` cannot see them, by construction. It redefines `--color-primary` (deep forest
green `#0d2f21`), `--color-accent` (emerald `#15803d`), `--color-bg` (`#f4f7f9`),
`--color-text` (`#172b3a`), `--color-text-subtle` (`#667085`) and the radius/shadow scale,
plus shell geometry tokens (`--console-sidebar`, `--console-topbar`, `--console-bottomnav`).

**Layout.** Desktop (≥64rem): a 16rem left sidebar (grouped nav, active row highlighted,
Security at the foot), a sticky top bar with the brand, notices bell and Sign out.
Tablet/phone: a compact 56px header with the brand, bell and a menu button, a full-height
drawer (all screens + Security + Sign out), and a fixed bottom tab bar (Orders, Tasks,
Menu, Venues, Reports — filtered by permission). One source (`lib/console-links.ts`)
feeds all three, so they cannot disagree.

**Hierarchy.** Welcome row (greeting + context + a link to Reports) → four real statistics
cards → the "Where to go" card grid (3 cols ≥64rem, 2 ≥48rem, 1 on a phone) → the customer
site link → the business switcher.

**Stats — real figures only.** `lib/console-overview.ts` runs four parallel queries
(`orders` in a 30-day window, all `venues`, non-archived `menu_items`, and paid sales via
`summariseOrders`, the same rule the Reports page uses). It returns **`null`** for a figure
it cannot read, and `overviewMetrics` then omits that card rather than printing 0. No trend
percentages: the type has no field for them, because there is no comparison series behind
this screen. `lib/console-overview.test.ts` locks both rules.

**Card order is a decision.** `lib/console-map.ts` holds the dashboard order (Orders,
Venues, Menu, Variants first) and the sidebar grouping (Today / Catalogue / Team /
Business), with recorded exclusions (the brand link, Security, and `/console/orders/take`,
which is an action on the board rather than a module). `lib/console-map.test.ts` guards
the drift.

**The phone tab bar is derived, not hand-written (fix, 2026-12-28).** The first cut
carried its own hardcoded tab list and silently dropped "Take an order" — a waiter's
whole day is Orders, Take and Tasks, so their bar fell to two tabs. The tabs are now
`bottomNavHrefsFor(actor)` in `console-links.ts`: the permission-filtered
`primaryNavFor` list, capped at `CONSOLE_BOTTOM_NAV_MAX` (5). When it overflows it is
`/console/orders/take` that gives up its slot (an action on the board, not a
destination), so an owner gets Orders/Tasks/Menu/Venues/Console and a shift worker keeps
Orders/Take/Tasks. Anything left out of the bar is in the drawer, which lists every
page. Four tests in `console-links.test.ts` hold this line.

**Account actions are in every menu presentation (fix, 2026-12-28).** The first cut put
"Sign out" only in the desktop top bar, and Security only in the sidebar foot — so a user
who looked for logout *in the menu* found nothing (reported the same day). Now all three
presentations carry it, from one `SignOutItem` component in `console-nav.tsx`:

| Presentation | Security | Sign out |
|---|---|---|
| Desktop sidebar foot | ✓ | ✓ |
| Desktop top bar | — | ✓ (pill) |
| Phone/tablet drawer foot | ✓ | ✓ (44px touch target) |

Sign out is a **POST form**, never a link — a prefetch or an image tag must not be able to
end a session. It is reached by keyboard at the same place a pointer reaches it (verified:
22 tab stops on `/console`, focus lands on the submit button). The sidebar footer is
`margin-top: auto` + a divider, so it sits at the bottom of the rail and stays in view on a
1280×720 laptop (button bottom 700px of 720) with the nav list scrolling above it.

**Deliberately NOT done.**

- **Not one design system for every dashboard yet.** The brief says to stop after the
  owner dashboard and wait for approval; Admin, Staff and Customer are untouched.
- **No serif display face.** The console uses Plus Jakarta Sans throughout (tokens
  `--font-display`), matching the reference image; the serif is no longer applied to
  console headings.
- **No invented growth badges, no date picker.** The date chip is a link to Reports (the
  only place this app has a date filter), not a button that opens nothing.
- **Icon hue is decoration.** Each card's tile has its own hue, but it never carries
  meaning; the label does. Every pair clears WCAG AA (`scripts/contrast-check.mjs`).

### Component rules

1. **No inline `style={{}}` in new code.** The console's current inline styles are the debt
   this milestone repays — each manager component now carries its own `inputStyle`,
   `primaryButtonStyle`. Move to one `components/ui/` set: `Button`, `Field`, `Input`,
   `Select`, `Card`, `Table`, `Badge`, `Dialog`, `EmptyState`.
2. **One primary action per screen.** The board's Accept button and the take-order screen's
   Send button are it. Everything else is secondary or a link.
3. **Empty states are written, not blank.** Every list has a sentence saying what to do next.
4. **Density is a token, not a guess.** Console rows 36 px, padding 8–12 px, body 13–14 px.
   The menu uses 44 px minimum tap targets (NFR-006).
5. **Money is never truncated.** Wrap or widen; never `text-overflow: ellipsis` on a figure.
6. **Status colours pair with text, never colour alone** — `unpaid` is Word + colour, not a
   red dot. NFR-006 and colour-blind users.
7. **Focus rings are visible** on every interactive element (3–4 px, `--ring`).
8. **`prefers-reduced-motion` is respected** on every transition.

### What we deliberately rejected

- **A dark theme for v1.** The console is used in a lit restaurant. Recorded as a phase-2
  candidate; tokens make it a low-cost add later.
- **A component library with a heavier runtime** (shadcn/Radix, MUI). NFR-001 on Nigerian
  mobile data; the screens are simple enough that the shared primitives are ~20 small
  components. Reconsider if the component count grows past ~40.
- **An icon font.** Inline SVG only — an icon font blocks first paint and adds a request.
- **Restyling the customer menu with VHM's own colours.** It is white-label; the business's
  published theme is the palette (FR-007). Our typography is the only thing we impose.
- **Glassmorphism / AI-purple gradients** on either surface. Anti-pattern from the style
  research: a trust surface (money, orders) earns nothing from decoration.

## Deployment implications

Derived from `hosting-capability.md`, not from assumptions.

- **Build:** git push → Vercel `next build` on Node 24 → static assets to the CDN,
  server functions deployed. Every branch gets a preview deployment with its own
  Supabase branch database.
- **Migrations:** Supabase CLI from a workstation or CI, never by hand in
  production. Expand-first pattern with a written rollback per migration.
- **Scheduled tasks (Vercel Cron):** reserve release daily; session auto-close
  every 15 min; payout batch daily (paid plan only); webhook reconciliation hourly;
  nightly wallet-versus-ledger reconciliation.
- **No persistent process anywhere.** Nothing here assumes a worker or a socket
  server: realtime is Supabase, scheduling is cron, queues are database tables with
  a claim-on-read pattern.
- **Wildcard subdomain:** `*.order.vhm.ng` must be added to the Vercel project of
  the **orders** platform (not the `community.vhm.ng` project) with a wildcard DNS
  record in Cloudflare. `vhm.ng` and `villageheadmaster.ng` are already live and
  `community.vhm.ng` already runs a production platform, so DNS is under VHM's
  control.
- **Slugs must never shadow a first-level name.** `community`, `www`, `admin`,
  `app`, `api`, `mail`, `billing`, `support` and `status` are reserved. The
  namespace under `order.` reduces the blast radius but does not remove the need
  for a reserved list.
- **File permissions:** not applicable — no writable filesystem; uploads go to
  Supabase Storage.
- **Environment variable names:** `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
  `PAYSTACK_SECRET_KEY`, `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY`,
  `PAYSTACK_WEBHOOK_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `VAPID_SUBJECT`, `EMAIL_PROVIDER_KEY`, `PLATFORM_BASE_DOMAIN`, `CRON_SECRET`.

## Rejected alternatives

Each entry states what was considered and why it was rejected.

### Rejected: one tenant per venue

**Why rejected:** the first client's restaurant, bar, hotel and court are one
commercial entity with one owner who needs consolidated reporting (FR-057).
Separate tenants would mean four logins, four menus, four wallets and no group
view. The venue is modelled as a sub-unit instead.

### Rejected: modelling a "table" as the ordering primitive

**Why rejected:** the client has tables, hotel rooms and a basketball court. A
`table` model would need parallel room and court tables with duplicated order
logic. One `service_points` table with a `kind` discriminator gives one ordering
flow, one QR mechanism and one board, and lets courts carry slots later without a
schema rewrite.

### Rejected: treating a court booking as a menu item

**Why rejected:** a booking has a start time, a duration and an exclusivity
requirement. As a menu item it cannot prevent double booking and cannot be
reported as utilisation. Modelled as `resources` plus `bookings` with a database
exclusion constraint (FR-052).

### Rejected: a single linear order status

**Why rejected:** with prepaid online orders an order can be `paid` while
`preparing`; with cash it can be `served` while `unpaid`. One column cannot express
both, and collapsing them produced the "marked paid when served" bug class. Two
tracks with a checked state machine instead (FR-020, FR-021).

### Rejected: computing commission at withdrawal instead of per transaction

**Why rejected:** this was the client's initial preference. Per-transaction
deduction is auditable per order, is what the business expects to see, does not
vanish if a business never withdraws, and avoids refund-after-payout arithmetic.
The ledger is identical either way; only the timing of the debit differs. Recorded
as a correction in `.aidev/discovery-notes.md`.

### Rejected: commission on gross including tax

**Why rejected:** charging commission on VAT takes a cut of money the business owes
the government. Commission is computed on the commissionable subtotal after
discounts, excluding tax and service charge (business rule 5).

### Rejected: a mutable wallet balance column

**Why rejected:** a mutable balance is corrupted by any partial failure and cannot
be reconciled. An append-only ledger with a derived balance makes every kobo
explainable, and turns AC-004 into a test rather than a hope.

### Rejected: Supabase RLS as the primary authorisation mechanism

**Why rejected:** RLS is excellent defence in depth, but it is invisible in code
review, hard to unit test, and bypassed by the service-role key the server must use
for webhooks. `policy.can()` is the control; RLS is the second lock.

### Rejected: custom CSS or a page builder per business

**Why rejected:** arbitrary CSS is an injection surface and makes cross-tenant
support impossible. Branding is constrained to a typed token set (logo, colours,
cover, layout, type scale) rendered as CSS custom properties. Explicitly out of
scope in the requirements.

### Rejected: full offline-first with a local database

**Why rejected:** conflict resolution across two staff devices editing one order
creates bugs worse than the outage it solves, for weeks of extra work. Read cache
plus an idempotent write queue gives most of the benefit at a fraction of the risk
(FR-065).

### Rejected: thermal printer integration in v1

**Why rejected:** Vercel serverless cannot hold a socket to a LAN printer, and it
needs per-venue driver work. Web boards plus push satisfy v1; printing is a
documented phase-2 item.

### Rejected: a separate SPA plus API deployment

**Why rejected:** it doubles the deploy and auth surface — two token audiences, two
CORS policies — for no benefit. Server-rendered pages plus server actions ship as
one artefact.

### Rejected: storing cart prices in the session or client

**Why rejected:** a customer could tamper with the total. The client submits item
ids, quantities and modifier ids only; the server recomputes every price at order
creation (business rule 1, FR-014).

### Rejected: Paystack Split Payments instead of a platform-held wallet

**Why rejected, now confirmed empirically:** split payments route funds straight to
the business and cannot support the requested wallet-with-balance-withdrawal model,
and they hand commission collection to Paystack's rules. The wallet model is what
makes the "incoming balance" dashboard possible.

This is no longer a theoretical risk. The arrangement is **already live and proven**
on `community.vhm.ng`: customers pay into VHM's Paystack account, the receiver's
share is credited to a wallet, and withdrawal is fulfilled through Paystack transfer
recipients (`apps/web/src/app/api/wallet/withdraw/route.ts`). VHM holds the
licensing. Split payments are therefore not required.

### Corrected: where the platform's margin actually comes from

**This corrects an earlier recommendation in this document.** I previously argued
that the gateway fee must be borne by the business, because 5% of a small order is
less than Paystack's charge. The existing platform solves the same problem a
different and better way — **a fee charged to the payer at checkout**, not only a
deduction from the receiver:

| Mechanism | Rate | Capped |
|---|---|---|
| Payer (customer) flat service fee | ₦50 per transaction | — |
| Receiver percentage fee | 2.5% | ₦3,000 |
| Receiver flat fee | ₦100, only on transactions ≥ ₦2,500 | — |

So a ₦3,000 order costs the customer ₦3,050, and the receiver nets ₦3,000 − (₦75 +
₦100) = ₦2,825. The platform keeps ₦225, which comfortably covers a ~₦145 Paystack
charge. **The payer fee is what makes small orders profitable.** Commission on the
receiver alone does not.

**Decision for VHM Orders (recorded, needs the client's explicit agreement):**

- Customer-facing `service_fee_kobo`, default **₦50 flat**, shown as its own line
  on the order summary and receipt. Per-business configurable to zero.
- Commission on the business is a **flat 2.5%, capped at ₦5,000 per order**
  (client decision 2026-12-22; replaces the tiered 5% / 2.5% / ₦2,000 cap),
  computed on the commissionable subtotal.
- **The service fee is not commissionable** — charging commission on our own fee
  would be double-dipping.
- Whether VHM or the business absorbs the Paystack gateway fee is a **commercial
  choice, not a technical one**. The current platform has the platform absorb it and
  still profits because of the payer fee. With a ₦50 payer fee, absorbing it is
  viable; without one, the business must absorb it or VHM loses money on small
  orders.

### Decided: append-only ledger, confirmed by the client on 2026-12-11

This was put to the client as a choice between matching the proven
`community.vhm.ng` pattern (store `wallets.balance`, overwrite it on each event,
append `wallet_transactions` alongside) and deriving the balance from an
append-only ledger. **The ledger was chosen deliberately.**

Why, stated plainly: the existing pattern needs *two* writes per money event
(`UPDATE wallets.balance` plus `INSERT wallet_transactions`). If the second fails,
the balance and the history disagree, and nothing can prove which is right. The
existing withdraw route already carries a hand-written `// Revert wallet balance`
block for exactly this reason — a compensating write that can itself fail. With a
ledger there is one write, so there is no second thing to disagree with.

This matters more here than in the property platform because VHM holds money
belonging to many separate businesses and pays it out later. When an owner disputes
a figure, a derived balance lets us point at the individual rows that sum to it.
It also makes AC-004 ("ledger sum equals available plus reserve, to the kobo") a
test that can actually fail, rather than a tautology.

**The cost we accept, explicitly:** reading a balance is `SUM(entries)` rather than
a column lookup, and the code is unfamiliar relative to the existing platform.
That cost is contained by two things — an index on `(business_id, created_at)`, and
`wallets.cached_balance_kobo`, a cache refreshed in the same transaction that writes
the ledger entry. The cache is never the authority; `lib/ledger.ts` recomputes the
sum on demand and a nightly job asserts the cache matches it. If the nightly check
ever fires, the ledger wins and the cache is rebuilt.

### Rejected: storing no ledger and mutating a balance directly

**Why rejected (client decision, 2026-12-11):** the existing platform deducts the
wallet balance immediately on withdrawal request and refunds it on failure, keeping
`wallet_transactions` as a history table. That works, but the balance is the
authority and the history is a side-effect, so a partial failure that misses one
write leaves no way to prove what the balance should have been.

VHM Orders keeps the append-only ledger: the balance is **derived**, and
reconciliation is a test (AC-004) rather than a manual investigation. The risk of
diverging from proven code is contained by unit-testing the ledger maths against
the same scenarios the existing platform already handles, and by migrating the
tested pure fee functions from `packages/core` rather than reinventing them.

## Open technical questions

| # | Question | Blocks | Status |
|---|---|---|---|
| T1 | ~~Does Paystack permit VHM to receive customer funds and pay businesses out?~~ | — | **resolved 2026-12-11** — licence held and the model is already live on `community.vhm.ng`; verified in source. Residual: obtain written Paystack confirmation for the compliance file. |
| T2 | Is the Vercel plan paid (for daily cron), or must payout batches be super-admin triggered in v1? | Automatic daily payout (FR-036) | open |
| T3 | Which email provider, and is the sending domain verified with SPF and DKIM? | Invites and receipts | open |
| T4 | ~~Does the client own the domain and control its DNS?~~ | — | **resolved 2026-12-11** — `vhm.ng` and `villageheadmaster.ng` are live under VHM control. Wildcard record still to be added. |
| T5 | Realtime subscriptions (simpler, per-connection cost) or 10-second polling everywhere (cheaper, worse)? | Board responsiveness (FR-038) | open — default: realtime with polling fallback |
| T6 | Can we require one successful page load per shift so the PWA cache is populated before a signal drop? | Offline behaviour (FR-065) | open |
| T7 | Do we reuse the existing `community.vhm.ng` Supabase project, or stand up a separate one for orders? | Data isolation, auth, migration effort | open — **recommendation: separate project.** Sharing means one breach or one bad migration hits the property platform too, and the tenant models differ. |
| T8 | Can `packages/core` wallet and fee logic be shared with the orders platform, or must it be reimplemented? | Consistency of commission maths | open — **recommendation: extract the tested pure functions into a shared package rather than copying them.** |
