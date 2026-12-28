---
status: approved            # draft | approved
approved_by:  Tekenah Preye Silas           # name of the human who approved — never an agent
approved_at: 2026-12-11            # YYYY-MM-DD
project: VHM Orders (This is not the final name as we will think of a better one later)
profile: nextjs-ts
---

# Requirements — VHM Orders

> **Source of truth.** Every design decision and every task traces back here.
> Do not invent a decision the client has not made. If something is unknown,
> put it in *Open questions* and say what it blocks.

Drafted 2026-12-11 from the discovery interview. Raw answers live in
`.aidev/discovery-notes.md`; this file is the contract of *what*.

---

## Project overview

**Problem.** Hospitality businesses (restaurants, bars, hotels, leisure
facilities) take orders verbally, on paper, or through WhatsApp. Orders are
missed, table-to-kitchen communication breaks down, stock is guesswork, and the
owner has no reliable view of sales across departments. Existing QR-ordering
products are single-venue, single-brand and expensive.

**What we are building.** A **multi-tenant, white-label ordering platform**
operated by Village Headmaster (VHM). Each business gets a branded
customer-facing ordering site on its own subdomain. Customers order by scanning
a venue's QR code (one code per venue, printed as many times as the owner likes)
or by opening the link directly. Staff process orders on a live board. Managers
configure the business, delegate shift tasks and monitor sales, stock and
bookings across venues. VHM operates as super administrator, provisions every
business, and earns commission on platform-processed payments.

The commercial shape is Shopify-like: the platform provides the machinery and
the payment rail; the business owns its brand and its customers.

**Success measure (observable).**
1. The first client (a compound with restaurant, bar, hotel and basketball
   court) takes live customer orders across all four venues through the platform.
2. Every completed online payment is visible in the business wallet with
   commission shown as a separate line, and VHM can pay the business out.
3. VHM can provision a second business end to end without touching a database.

---

## Scope

### In scope (release 1)

- Multi-tenant architecture: one business → many venues → service points.
- Super-admin provisioning of businesses. No self-serve billing.
- Public VHM marketing landing page with a business signup request form.
- Branded customer ordering site per business: theme controls + 3 menu layouts.
- Service points: **table** (restaurant/bar), **room** (hotel), **court** (leisure).
- One QR code per **venue** (client decision 2026-12-24); a venue may optionally ask
  the guest which table they are at. Venues are opened and closed for ordering by the
owner.
- Menu: categories, items, required variants, optional modifier groups, per-venue
  availability and per-venue pricing.
- Guest checkout: name + phone required, email optional. Optional account for
  order history and loyalty.
- Table sessions: a guest arriving at an occupied table joins the shared session
  or orders separately.
- Order lifecycle with **two independent tracks** (fulfilment and payment).
- Station routing by product category (Bar / Kitchen / Hotel Kitchen / custom).
- Staff boards: web kitchen display on tablet/PC **and** phone web push + sound.
- Staff actions: activate service point, accept, reject, mark preparing/ready,
  serve, complete, cancel.
- Custom staff roles from permission checkboxes, plus five editable presets.
- Shift checklists and one-off assigned tasks with timestamps.
- Inventory: per-item stock levels, low-stock alerts, audited manual adjustments,
  usage report. No ingredient/recipe deduction.
- Court booking: bookable resource, time slots, hourly pricing with optional
  peak/off-peak, duration, cash or online payment.
- Online payment via Paystack into the VHM merchant account.
- Per-business wallet with an immutable ledger.
- Tiered commission: 2.5% flat, capped ₦5,000 (client decision 2026-12-22).
- Payouts: on request after settlement, plus daily automatic for eligible
  businesses; minimum ₦5,000. Reserve is OFF by default (2026-12-22).
- Loyalty points and discount codes with usage limits.
- Reporting: sales, commission, stock, staff activity, per venue and consolidated.
- Super admin: businesses, commission overrides, payouts, audit log.
- Staff app reads from cache, queues actions and resyncs after a disconnect.

### Out of scope (explicit exclusions)

> Required. A scope without exclusions is not a scope.

- Self-serve business signup with card billing. V1 signup is a request form that
  VHM approves.
- Custom domains per business. V1 is subdomain only; custom domains in phase 2.
- Drag-and-drop page builder, custom CSS or arbitrary fonts per business.
- Recipe / bill-of-materials inventory deduction. Phase 2.
- Gym / hotel leisure memberships with recurring billing. Phase 2.
- Native iOS/Android apps. V1 is a responsive PWA; native follows the web.
- Full offline-first sync (local database, conflict resolution). V1 caches reads
  and queues writes only.
- Delivery dispatch and driver assignment. V1 records an address and fee only.
- Multi-currency. Naira only in v1; currency is stored per business for later.
- Accounting-system integrations (QuickBooks, Sage, Zoho).
- Customer-to-business chat or table-side messaging.
- Refund automation beyond staff-initiated, ledger-recorded refunds.
- Printed thermal kitchen tickets. Boards and push only in v1.
- Hotel PMS integration (folios, check-in, charge-to-room).

---

## Tenancy model

```
Platform (VHM)
└── Business (tenant)            e.g. "Zema Global"
    ├── Venue: Restaurant        service points: Table 1..N
    ├── Venue: Bar               service points: Table/Counter 1..N
    ├── Venue: Hotel             service points: Room 101..N
    └── Venue: Basketball Court  service points: Court A, B
        └── Menu library (owned by the business, availability set per venue)
```

**Rules.**

- The business is the billing and branding unit. One owner login sees all venues.
- A venue is an operating unit with its own hours, staff assignment, stations and
  reporting line.
- A service point belongs to exactly one venue and is what a customer scans.
- The menu library belongs to the business. Each venue chooses which categories
  and items it offers and may override the price per venue.
- Rooms may be ordered to from any venue (room service), so an order records both
  a **service point** and an **originating venue**.
- Staff are assigned to one or more venues. Permissions come from their role and
  are limited to their assigned venues unless the role grants business-wide scope.

---

## Users and permissions

| Role | Can do | Must not do |
|---|---|---|
| Platform Super Admin (VHM) | Create/suspend businesses, set commission, view all ledgers, approve payouts, read audit log | Edit a business's menu content; place orders as a business; alter immutable ledger entries |
| Business Owner | Everything within own business: venues, menu, staff, roles, branding, reports, payouts | See another business's data; change platform commission; access platform settings |
| Manager (preset) | Manage venues, menu, staff, roles, tasks, refunds, service point activation, reports | Change billing/ownership; delete the business |
| Waiter (preset) | View assigned-venue orders, accept, serve, take staff-side orders, activate owned tables | See other venues' totals; edit menu; issue refunds; see commission |
| Kitchen (preset) | View station queue; mark items preparing/ready | See customer phone numbers by default; see money; cancel without reason |
| Cashier (preset) | Mark cash paid, close bills, view venue takings | Edit menu; manage staff; change commission |
| Front Desk (preset) | Manage rooms, bookings and check-in context | Edit menu; see commission |
| Customer (guest) | Browse menu, order on an active service point, view own order, pay online | See other customers' orders; see staff screens; order on an inactive point |
| Customer (registered) | Above, plus order history, saved details, loyalty points | Access another customer's history |

**Rules.**

- Roles are **custom**, built from permission checkboxes. The six presets are
  created for every business automatically and may be cloned, not deleted.
- Any permission a role lacks must be **enforced server-side**. Hiding a button
  is presentation; the server is the authority.
- At least one role per business must retain `business.manage`; the platform must
  refuse to leave a business without an administrator.

---

## Functional requirements

**Tenancy and provisioning (TEN)**

### FR-001 — VHM can provision a business

- **Role:** Platform Super Admin
- **Behaviour:** Super admin creates a business with name, slug, owner email,
  phone, currency and optional commission override. The platform creates the
  business, its six preset roles, its owner account and a one-time invite. Venues
  are created by the owner afterwards.
- **Acceptance:** Given a business created by super admin, when the invite is
  accepted the owner signs in and reaches their dashboard, and the business slug
  resolves to its customer site.
- **Priority:** must-have

### FR-002 — Business slugs are unique and validated

- **Role:** Platform Super Admin
- **Behaviour:** The slug is a **URL path segment** on the platform domain
  (`order.vhm.ng/<slug>`) and also remains a valid DNS label so it can later become
  a subdomain or a custom domain. Slugs are lowercase `a-z0-9-`, 3–40 characters,
  contain at least one letter, and may not start or end with a hyphen or contain
  two consecutive hyphens. Reserved words are rejected: infrastructure names
  (`admin`, `api`, `www`, `app`, `mail`, `smtp`, `cdn`, `static`, `status`),
  commercial names (`billing`, `payments`, `support`, `help`, `docs`, `legal`),
  existing VHM services (`community`, `villageheadmaster`, `vhm`, `orders`),
  platform routes (`t`, `s`, `bookings`, `webhooks`, `cron`), and role surfaces
  (`staff`, `manage`, `dashboard`, `login`, `register`, `account`).
- **Acceptance:** Given the slug `admin` or `s`, when submitted, the request is
  rejected with a reason and nothing is created. Given `Zema`, the request is
  rejected because uppercase is not silently lowercased.
- **Priority:** must-have

### FR-002a — Every tenant has one canonical URL

- **Role:** Platform
- **Behaviour:** A business has exactly one **canonical** public URL. At launch this
  is `order.vhm.ng/<slug>`. Any other URL that reaches the same business
  (a subdomain, or a custom domain once enabled) **301-redirects to the canonical
  URL**, so search engines and shared links do not split across aliases and a
  printed QR code never silently changes meaning. Super admin can set the canonical
  URL to a custom domain per business.
- **Acceptance:** Given a business whose canonical URL is `order.vhm.ng/zema`, when
  a visitor reaches `zema.order.vhm.ng`, the server responds 301 to
  `order.vhm.ng/zema` — not 200 with duplicated content. After super admin sets the
  canonical URL to `order.zemasbar.com`, the previous path 301s to the custom domain.
- **Priority:** must-have

### FR-003 — Business can be suspended

- **Role:** Platform Super Admin
- **Behaviour:** Suspending blocks new orders and customer site access with a
  clear message, while preserving all data and history.
- **Acceptance:** Given a suspended business, when a customer opens its site they
  see a "not currently accepting orders" page and cannot order; after
  unsuspending, ordering works with no data loss.
- **Priority:** must-have

### FR-004 — Tenant isolation is enforced on the server

- **Role:** All
- **Behaviour:** Every query for business-owned data is scoped to the caller's
  business. No request may read or write another tenant's rows.
- **Acceptance:** Given a signed-in staff member of business A, when they request
  a record belonging to business B by changing the ID, the server responds 404 and
  returns no field from B.
- **Priority:** must-have

**Business signup and marketing (SGN)**

### FR-005 — Public landing page with signup request

- **Role:** Visitor (business owner)
- **Behaviour:** A public page describes the platform and captures a signup
  request: business name, contact name, email, phone, business type, **which venue
  types the business has** (checkboxes: restaurant, bar, basketball court, hotel —
  client decision 2026-12-24) and venue count. Submission creates a *pending request*
  visible to super admin. It does not create a live business.
- **Acceptance:** Given a completed signup form, when submitted, a pending request
  appears in super admin and no business, user or slug is created. Given a compound
  business, when the owner ticks restaurant, bar and court, all three are stored on
  the request so the platform knows which venue kinds and permissions to set up.
- **Priority:** must-have

### FR-006 — Super admin approves or rejects a signup request

- **Role:** Platform Super Admin
- **Behaviour:** Approving converts a request into a provisioned business (FR-001).
  Rejecting records a reason and notifies the applicant.
- **Acceptance:** Given a pending request, when approved, a business is created
  exactly once and the request marked approved; approving again creates nothing.
- **Priority:** must-have

**Branding and customer site (BRD)**

### FR-006a — Short share links for businesses

- **Role:** Business Owner / Manager
- **Behaviour:** Each business has an optional short share link (for example
  `vhm.ng/zema`) that 301-redirects to its canonical URL, for use in WhatsApp,
  social posts and printed marketing. Super admin may create additional aliases and
  disable an alias without breaking the canonical URL. Aliases are unique platform
  wide, validated with the same rules as slugs, and may not shadow a reserved word.
- **Acceptance:** Given an active alias `vhm.ng/zema`, when visited, the server
  returns 301 to the business's canonical URL. Given a disabled alias, when visited,
  the server returns 404 while the canonical URL still returns 200. Given two
  businesses attempting the same alias, the second is rejected.
- **Priority:** should-have (v1)

> **Rule that must not be broken:** a printed QR code always encodes the
> **canonical URL**, never a short link. A redirect is an extra hop and an extra
> failure point between a guest scanning and seeing a menu, and retiring or moving
> a short-link domain would turn every sticker on every table into a dead link.

### FR-007 — Business controls its customer-facing theme

- **Role:** Business Owner / Manager
- **Behaviour:** Sets logo, primary and secondary colour, cover image, tagline,
  about text, opening hours, contact phone and social links. Changes are
  previewable before publishing.
- **Acceptance:** Given an unpublished theme change, when a customer loads the
  site they see the previously published theme; after publishing, the new one.
- **Priority:** must-have

### FR-008 — Business chooses one of two menu layouts

- **Role:** Business Owner / Manager
- **Behaviour:** List or grid, set at business level with optional
  per-venue override. List is the default and is text-only (no dish photos); grid
  shows two-column photo tiles. The gallery layout was removed 2026-12-24 on client
  feedback (one large photo card per dish was too big on a phone).
- **Acceptance:** Given layout = list, when a customer opens the menu, categories
  render vertically and the choice persists across reloads.
- **Priority:** must-have

### FR-009 — VHM attribution is present and not removable

- **Role:** Platform
- **Behaviour:** Every customer-facing page shows a "Powered by Village
  Headmaster" badge linking to the platform site. No business setting removes it
  in v1.
- **Acceptance:** Given any published business site, when rendered, the badge is
  present in the served HTML and no setting disables it.
- **Priority:** must-have

### FR-009a — The business landing page is a shop window that can hand off to a venue

- **Role:** Customer (guest), arriving without a QR code
- **Behaviour:** A business's clean URL (`order.vhm.ng/<business>`) is its
  landing page, not a menu. It shows the business's brand, hero photographs,
  tagline, featured dishes and one card per venue, so a guest who found the business
  from Instagram or a Google search sees a real restaurant rather than a dead end.
  Choosing a venue opens that venue's own page (`/<business>/v/<venue-slug>`), which
  shows that venue's menu and an **"Start an order"** button. That button leads to the
  venue's QR URL (`/<business>/t/<venue token>`) - the same page its printed code
  opens - so the landing page and the QR share one ordering experience.
- **Updated 2026-12-24:** the old per-table picker on the venue page is retired. The
  venue QR is the single ordering door, and the table prompt (FR-020d) lives there. A
  venue needs no tables at all to take orders - a court or a hotel reception has none
  and its venue page still offers the ordering button.
- **Acceptance:** Given a business with at least one venue, when a guest opens
  `order.vhm.ng/<business>`, they see a card per venue; choosing one opens that venue's
  page with a "Start an order" button that points at the venue QR URL. Given a business
  with no active venues, the landing page states that ordering is closed and offers no
  venue cards.
- **Priority:** must-have
- **Recorded:** 2026-12-14; rewritten 2026-12-24 when the QR moved to the venue.

**Menu and catalogue (MEN)**

### FR-010 — Manager manages categories and items

- **Role:** Manager
- **Behaviour:** Create, edit, reorder, hide and archive categories and items. An
  item has name, description, image, base price, category, preparation station,
  per-venue availability and an optional stock link.
- **Acceptance:** Given a hidden item, when a customer loads the menu the item is
  absent; when unhidden it appears in the correct category and order.
- **Priority:** must-have

### FR-011 — Items support required variants and optional modifiers

- **Role:** Manager
- **Behaviour:** An item may have one variant group with exactly one required
  selection (e.g. Full / Half) and any number of modifier groups with min/max
  selections and per-option prices (e.g. Extra plantain +₦500).
- **Acceptance:** Given an item with a required variant group, when a customer
  adds it without choosing, the add is blocked; the server rejects such an order
  if submitted.
- **Priority:** must-have

### FR-012 — Modifier groups are reusable

- **Role:** Manager
- **Behaviour:** Modifier groups are library objects attachable to many items;
  editing a shared group updates every attached item after confirmation.
- **Acceptance:** Given a shared group attached to three items, when the manager
  adds an option and confirms, all three items expose the new option.
- **Priority:** must-have

### FR-013 — Per-venue availability and pricing

- **Role:** Manager
- **Behaviour:** An item may be offered at some venues and not others, and may
  carry a venue-specific price overriding the business price.
- **Acceptance:** Given an item available only at the bar, when a customer at a
  restaurant copies its URL, they cannot order it and it is absent from the
  restaurant menu.
- **Priority:** must-have

### FR-014 — Prices are computed server-side

- **Role:** Platform
- **Behaviour:** Line totals, variant and modifier prices, tax, service charge,
  discount and commission are all recomputed on the server from the stored
  catalogue. A client-submitted price is never trusted.
- **Acceptance:** Given a tampered request submitting ₦1 for a ₦5,000 item, when
  the order is created the stored price is ₦5,000 and the tampered value ignored.
- **Priority:** must-have

**Service points, QR and sessions (SES)**

### FR-015 — One QR code per venue (rewritten 2026-12-24)

- **Role:** Manager
- **Decided by:** client, 2026-12-24: *"the qrcodes should be venue-level, so the owner just
  prints same qr code multiple times and places them on strategic areas of the venue - tables
  for bar and restaurants, walls for basketball courts, reception desk for hotels."*
- **Behaviour:** The QR belongs to the **venue**, not to a table. Each venue has one
  printable QR code pointing at its ordering URL. The owner prints the same code as many
  times as they need and places it wherever guests are - on tables, on a court wall, at a
  reception desk. Scanning it opens that venue's menu; if the venue has tables and
  `ask_table_on_scan` is on (FR-020d) the guest is asked which table they are at.
  - A venue does **not** need any tables to take orders. A court or a hotel desk has none.
  - Codes can be regenerated (invalidating every printed copy of the old one) and printed
    from a print sheet - **one sticker per venue**.
  - **Retired:** the per-service-point QR (one sticker per table). `service_points.qr_token`
    still exists and a sticker printed before this decision still resolves to its venue, so
    nothing already printed stops working.
- **Acceptance:** Given a venue, when the owner opens the console, its one QR code is shown
  and can be copied, tested, regenerated and printed. Given a regenerated QR, when the old
  printed code is scanned it does not open a working ordering flow. Given a scan of the
  venue QR, the menu for that venue opens, and - when the venue asks - a table-number prompt
  appears before ordering.
- **Priority:** must-have

### FR-016 — A venue is inactive until the owner opens it for ordering (rewritten 2026-12-24)

- **Role:** Waiter / Manager
- **Behaviour:** A venue takes orders only while it is open for ordering. Scanning the venue
  QR of a closed venue shows the branded menu but offers no way to order; the owner (or a
  manager with `venue.manage`) opens and closes the venue from the console. Where a venue
  asks for a table (FR-020d), an individual table can also be opened or closed: a closed
  table cannot be chosen or ordered against.
- **Acceptance:** Given a closed venue, when a customer scans its QR and attempts to add an
  item, the platform shows that the venue is closed and the server rejects any order
  submitted against it. Given an open venue whose table is closed, the guest is told that
  table is not open and the server rejects the order.
- **Priority:** must-have

### FR-017 — Guest chooses to join or order separately

- **Role:** Customer
- **Behaviour:** When an active table already has a shared session, a new scan
  offers *Join this table's bill* or *Order separately*.
- **Acceptance:** Given Table 7 with an open shared session, when guest B joins,
  their items appear in the same bill; when guest C orders separately, C's items
  form a separate order on the same table and the cashier sees both.
- **Priority:** must-have

### FR-018 — Sessions are closed deliberately

- **Role:** Waiter / Cashier
- **Behaviour:** A session stays open until staff close it. Closing requires the
  bill settled, or records an explicit unpaid-closure reason. Closed sessions
  accept no new orders.
- **Acceptance:** Given a closed session, when a customer adds an item, the order
  is rejected and the customer is told the table has been closed.
- **Priority:** must-have

### FR-019 — Activity is time-bounded

- **Role:** Platform
- **Behaviour:** A session idle beyond a configured period (default 6 hours) is
  closed as abandoned.
- **Acceptance:** Given a session last active 7 hours ago, when the sweep runs it
  is closed as abandoned and a new scan starts a fresh session.
- **Priority:** should-have

**Ordering and lifecycle (ORD)**

### FR-020 — Two independent status tracks

- **Role:** Platform
- **Behaviour:** Every order carries `fulfilment_status` and `payment_status`
  independently.
  - Fulfilment: `new → accepted → preparing → ready → served → completed`, plus
    `rejected`, `cancelled`.
  - Payment: `unpaid → pending_payment → paid`, plus `refunded`, `partially_refunded`.
- **Acceptance:** Given an order paid online but not yet prepared, when marked
  paid, the fulfilment status is unchanged; neither track overwrites the other.
- **Priority:** must-have

### FR-020a — The kitchen only sees paid orders (decided 2026-12-13)

- **Role:** Platform
- **Decided by:** client, 2026-12-13. This is the model the platform exists to run.
- **Behaviour:** Fulfilment work begins **only after payment is confirmed**. An order
  that is unpaid does not appear on the staff board and cannot be accepted, prepared,
  served or completed.
  - The two tracks stay independent in *data* (FR-020) — payment changing never moves
    fulfilment — but the **transition into `accepted` requires `payment_status = paid`**.
  - An unpaid order remains visible to staff in a separate *Awaiting payment* list so it
    is never invisible, but it is not kitchen work.
  - Rejection and cancellation stay available while unpaid, because refusing an order is
    not fulfilment.
- **Why this is the right gate:** the platform's purpose is to process **paid** orders. A
  kitchen that starts cooking before payment risks food cost against money never received.
- **Acceptance:** Given an unpaid order at an open table, when staff open the board, the
  order is not among the fulfilment columns and the server refuses `new → accepted` with a
  clear message. Given the same order once paid, it appears and can be accepted.
- **Priority:** must-have
- **Depends on:** FR-027/FR-028 for online payment. From 2026-12-22 **online payment is
  the only payment path** (see the online-only decision below); the cash path is retired.

### FR-020b — Payment is online-only. Every order is paid before the kitchen sees it (superseded 2026-12-22)

- **Role:** Platform
- **Decided by:** client, 2026-12-22: *"cash orders shouldnt even be processed via the
  platform. we want the platform to only process orders paid for by customers first before
  they even get their order"*.
- **Behaviour:** The platform processes **paid orders only**:
  1. The guest scans the QR, picks items and checks out.
  2. The guest pays by **Paystack**.
  3. Only when the payment is confirmed (verified webhook) does the order appear to the
     staff assigned to that venue.
  4. Staff accept, prepare, serve and mark the order delivered/completed.
  - Every new order is created `payment_status = 'pending_payment'`, `payment_method =
    'online'`. There is **no cash path** and no "record cash paid" action.
  - `businesses.payment_timing` is **retired**; the kitchen gate refuses `new → accepted`
    while `payment_status <> 'paid'` for every business, unconditionally.
  - `payment.record_cash` is removed from the permission set and from the Manager and
    Cashier presets; the board shows unpaid orders in a read-only *Waiting for online
    payment* list.
- **Supersedes:** the 2026-12-13 decisions D2 (`payment_timing` per business) and D3
  (staff-recorded cash at the table). Kept here as history; the code no longer honours them.
- **Acceptance:** Given a new order at any business, when staff try to accept it before the
  webhook marks it paid, the database refuses the transition. Given a paid order, it can be
  accepted. Given no business, when staff look for a cash-payment control, there is none.
- **Priority:** must-have

### FR-020c — Several parties at one table, each paying separately (decided 2026-12-13)

- **Role:** Customer
- **Decided by:** client, 2026-12-13: *"multiple people can order separately even though
  they are on the same table as long as they pay."*
- **Behaviour:** A table has one **session** (so the kitchen can attribute work to a
  table) and may hold **many orders**, each with its own payment. Paying for one order
  releases only that order to the kitchen; it never pays for another party's.
  - A guest may **join** an existing bill — appending to a single order that is then paid
    once — or **order separately**, creating a new order paid on its own.
  - **Joining requires proof.** The guest who opened the bill holds a token; without it a
    passer-by scanning the same QR could append charges to a stranger's bill or read what
    they have spent. Deliverable: joining is offered only to a browser holding that token.
- **Acceptance:** Given Table 7 with an open shared bill, when guest B joins, B's items
  appear on that bill and B's browser can read it; when guest C orders separately, C gets
  a different order and a different reference, the cashier sees both against Table 7, and
  paying C's order does not affect B's.
- **Priority:** must-have
- **Relationship to FR-017:** FR-017 asks for the join/separate choice. This adds the
  payment rule that makes separate orders independently payable, and the token that makes
  joining safe.

### FR-020d — A venue chooses whether scanning asks for a table number (decided 2026-12-22, updated 2026-12-24)

- **Role:** Business owner
- **Decided by:** client, 2026-12-22: *"a popup asking table number if table numbers exist
  for the venue, this should be an option to enable or disable for venues in the owners
  admin dashboard in venue settings."*
- **Behaviour:** Each venue carries `ask_table_on_scan` (boolean, default **true**). When it
  is on and the venue has tables, a guest scanning the **venue QR code** sees the venue's
  menu behind a **table-number popup** and must answer before they can order; the answer is
  recorded on the order (`orders.service_point_id`) so staff know where to carry the food.
  When the setting is off, the guest goes straight to the menu and the order is placed
  against the venue with no table.
  - If the venue has **no** tables, no popup is shown whatever the setting says: a court or
    a hotel reception desk has nothing to pick.
  - The setting is per **venue**, not per business, because one business may run a
    counter-service bar (no table numbers) beside a table-service restaurant.
  - The popup is a convenience, not the guard: the server refuses a venue order with no
    table when the venue asks for one, so the rule cannot be bypassed by a hand-made
    request.
- **Acceptance:** Given a venue with tables and `ask_table_on_scan` on, when a guest scans
  the venue QR, the table popup is shown and the order cannot be placed until it is
  answered; the chosen table is stored on the order. Given the same venue with the toggle
  off, the menu is shown directly and the order is placed against the venue. Given a venue
  with no tables, no popup is shown.
- **Priority:** should-have

### FR-021 — Only legal transitions are accepted

- **Role:** Platform
- **Behaviour:** The server validates every transition. Backwards or repeated
  transitions are rejected.
- **Acceptance:** Given a completed order, when a request sets it to preparing,
  the server rejects with a clear message and the stored status is unchanged.
- **Priority:** must-have

### FR-022 — Guest places an order

- **Role:** Customer (guest)
- **Behaviour:** On an open venue the customer scans the venue QR, answers the table
  prompt where the venue asks for one, builds a cart, gives name and phone (email
  optional), optionally applies a discount code, and submits. They receive a reference
  and a status page. Online payment is the only payment path (client decision
  2026-12-22).
- **Acceptance:** Given a valid cart on an active table with name and phone, when
  submitted, exactly one order is created as `new` (payment `unpaid`, or
  `pending_payment` if online) and the status page opens by reference without an
  account.
- **Priority:** must-have

### FR-023 — Staff take an order on behalf of a guest

- **Role:** Waiter
- **Behaviour:** Staff select a service point, build the cart through the same
  catalogue rules, and record whether payment was taken as cash or is pending.
- **Acceptance:** Given a waiter order recorded as cash, when saved, the order is
  `accepted`/`paid` with method `cash` and commission ₦0.
- **Priority:** must-have

### FR-024 — Staff can reject or cancel with a reason

- **Role:** Waiter / Manager
- **Behaviour:** Rejection and cancellation require a reason from a configured
  list plus optional free text. Cancelling an online-paid order requires a refund
  decision.
- **Acceptance:** Given a paid online order, when cancelled, the platform requires
  a refund action and the ledger shows the refund.
- **Priority:** must-have

### FR-025 — Order totals show a full breakdown

- **Role:** Customer, Staff
- **Behaviour:** Displays subtotal, discount, tax (if enabled), service charge (if
  enabled), the platform service fee (if enabled), delivery fee (if applicable),
  tip (if enabled) and total. Staff also see the commission line. The service fee
  is a visible separate line, never folded silently into the prices.
- **Acceptance:** Given an order with a discount, service charge and service fee
  enabled, when displayed, the lines sum exactly to the total to the kobo, and the
  service fee appears as its own labelled line on both the cart and the receipt.
- **Priority:** must-have

### FR-026 — Duplicate submission creates one order

- **Role:** Platform
- **Behaviour:** A resubmitted or double-clicked checkout with the same
  idempotency key produces one order.
- **Acceptance:** Given the same checkout payload submitted twice within five
  seconds, only one order exists and both responses return the same reference.
- **Priority:** must-have

**Payments, wallet, commission and payouts (PAY)**

### FR-027 — Online payment goes through Paystack

- **Role:** Customer
- **Behaviour:** Choosing pay-online initialises a Paystack transaction for the
  server-computed amount. Payment is confirmed **only** by a verified webhook,
  never by the browser return page.
- **Acceptance:** Given a client landing on the success callback without a valid
  webhook, when the webhook never arrives, the order stays unpaid and no wallet
  credit is made.
- **Priority:** must-have

### FR-028 — Webhooks are verified and idempotent

- **Role:** Platform
- **Behaviour:** The signature is verified against the secret. A repeated event for
  the same reference is processed once. A webhook whose amount or currency differs
  from the order is rejected and flagged.
- **Acceptance:** Given the same successful webhook delivered three times, the
  wallet is credited exactly once and one ledger entry exists.
- **Priority:** must-have

### FR-029 — Every money movement is a ledger entry

- **Role:** Platform
- **Behaviour:** A business wallet equals the sum of its ledger. Entry types:
  `order_payment`, `gateway_fee`, `commission`, `refund`, `payout`,
  `reserve_hold`, `reserve_release`, `adjustment`. Entries are immutable and
  reference their source order or payout; corrections are new opposite entries.
- **Acceptance:** Given any wallet, when all entries are summed, the result equals
  available balance plus held reserve, and no entry can be edited or deleted
  through the application.
- **Priority:** must-have

### FR-030 — Commission is a flat rate, capped (client decision 2026-12-22)

- **Role:** Platform
- **Behaviour:** Commission on an online payment is a flat **2.5%** of the
  commissionable value, **capped at ₦5,000** per order. Cash is ₦0. The schedule
  is configurable per business by super admin.
- **Acceptance:** Given a ₦50,000 online order at the default schedule, commission
  is ₦1,250; given ₦10,000, commission is ₦250; given ₦500,000, commission is
  capped at ₦5,000 (not ₦12,500).
- **Priority:** must-have
- **Change note (2026-12-22):** replaced the earlier tiered schedule (5% of the
  first ₦20,000 + 2.5% above, capped ₦2,000) at the client's decision.

### FR-031 — VHM bears the gateway fee, out of its own commission

- **Role:** Platform
- **Behaviour:** The Paystack fee is borne by **Village Headmaster**, not the
  business and not the customer. It is recorded as a platform-side ledger line so
  platform margin is measurable, and it is **never** subtracted from the amount
  credited to the business wallet. Commission is calculated on the commissionable
  order value, not reduced by the gateway fee.
- **Acceptance:** Given a ₦10,000 online order where Paystack charges ₦250 and
  commission is ₦500, the business ledger shows order_payment +₦10,000 and
  commission −₦500, leaving **₦9,500** credited. The ₦250 does not appear as a
  deduction to the business. The platform ledger records the ₦250 against platform
  margin.
- **Priority:** must-have

### FR-031a — Platform margin is measured per order, and negative margin is visible

- **Role:** Platform Super Admin
- **Behaviour:** For every online order the platform records gross commission, the
  customer service fee and the gateway fee, and derives net platform margin. Orders
  where net margin is negative are recorded and reportable, not hidden.
- **Acceptance:** Given a ₦2,000 online order with a ₦50 service fee, 5% commission
  and a gateway fee that exceeds the sum, the platform margin report shows a
  negative figure for that order and the aggregate for the period reflects it.
- **Priority:** must-have

### FR-032 — Commission is always shown to the business

- **Role:** Business Owner
- **Behaviour:** Each order detail and the wallet statement show the commission
  taken, the rate applied and whether the cap applied.
- **Acceptance:** Given any online order, when the owner opens it, the commission
  amount, effective rate and cap status are displayed.
- **Priority:** must-have

### FR-033 — Payouts require settled funds

- **Role:** Business Owner
- **Behaviour:** A payout may be requested only for available (settled, above
  reserve, above minimum) balance. Requests below ₦5,000 or above available
  balance are rejected.
- **Acceptance:** Given ₦3,000 available, when the owner requests a payout, it is
  rejected and no transfer is created.
- **Priority:** must-have

### FR-034 — Reserve is held and released — **OFF by default (client decision 2026-12-22)**

- **Role:** Platform
- **Behaviour:** The refund reserve is **disabled by default** (0%): no money is
  held back from an online payment. A business may opt in by setting
  `reserve_pct_bps`; when set, that percentage of each online payment is held for
  7 days and then released to available balance automatically.
- **Acceptance:** Given a ₦10,000 online payment with the default (reserve off),
  the whole amount is available and nothing is held. Given a business that opts in
  at 5%, ₦500 is held and released after 7 days.
- **Priority:** must-have
- **Change note (2026-12-22):** the client asked not to hold customers' money in
  reserve for now; the mechanism remains for a business that opts in.

### FR-035 — Payout execution is recorded and reversible on failure

- **Role:** Platform Super Admin
- **Behaviour:** Approving a payout creates a Paystack transfer, records the
  reference, and moves it `pending → paid → failed`. A failed transfer returns
  funds to available balance with an audit entry.
- **Acceptance:** Given a failed transfer, the wallet returns to its prior
  available balance and the payout shows `failed` with the provider reason.
- **Priority:** must-have

### FR-036 — Automatic daily payout is earned, not default

- **Role:** Platform Super Admin
- **Behaviour:** Auto daily payout may be enabled only after 30 days with no
  failed payouts and no open disputes. Super admin may revoke it.
- **Acceptance:** Given a business 5 days old, when the owner enables auto-payout,
  the setting is refused until eligibility is met.
- **Priority:** should-have

**Kitchen routing and staff boards (KIT)**

### FR-037 — Orders split into station tickets

- **Role:** Platform
- **Behaviour:** Each item carries a preparation station. On acceptance the order
  produces one ticket per station containing only that station's items.
- **Acceptance:** Given 2 beers and 1 burger at a bar table, when accepted, the bar
  station sees the beers and the kitchen station the burger, and neither sees the
  other's items.
- **Priority:** must-have

### FR-038 — Station boards are real-time

- **Role:** Kitchen / Bar staff
- **Behaviour:** A board shows new items without manual refresh, using a live
  subscription or short poll. New tickets are visually distinct until acknowledged.
- **Acceptance:** Given a board open on a tablet, when a new item is accepted for
  that station it appears within 5 seconds without interaction.
- **Priority:** must-have

### FR-039 — New-order alerts reach phones with sound

- **Role:** Staff
- **Behaviour:** Staff may enable web push for their assigned station; a new
  ticket sends a push with audible alert where supported, and an in-app sound when
  the board is open.
- **Acceptance:** Given a staff member who enabled notifications on Android
  Chrome, when an item is accepted for their station a notification arrives; the
  platform documents that iOS requires installing the site to the home screen.
- **Priority:** should-have

### FR-040 — Board survives a refresh and a reconnect

- **Role:** Kitchen staff
- **Behaviour:** Reloading or reconnecting restores the current station queue from
  the server, including tickets acknowledged during the gap.
- **Acceptance:** Given 4 open tickets, when the device loses network for 60
  seconds and reconnects, all 4 are shown and none lost.
- **Priority:** must-have

**Staff, roles and permissions (STF)**

### FR-041 — Custom roles from permission checkboxes

- **Role:** Business Owner / Manager
- **Behaviour:** A role is a named set of permissions from a fixed list:
  `orders.accept`, `orders.serve`, `orders.reject`, `payments.mark_paid`,
  `payments.refund`, `menu.manage`, `staff.manage`, `roles.manage`,
  `venues.manage`, `reports.view_all`, `reports.view_own_venue`, `tasks.assign`,
  `tasks.complete`, `wallet.view`, `payout.request`, `bookings.manage`,
  `inventory.manage`, `business.manage`. Six presets exist and are cloneable
  (Manager, Waiter, Bartender, Kitchen, Cashier, Front Desk).
  **The role name is flexible** — the owner can create a role with any name (for
  example "Kitchen assistant") and tick the permissions for it.
  **Per-person overrides (client decision 2026-12-24):** on top of the role, the owner
  can add or remove individual permissions for ONE staff member at any time, without
  affecting anyone else on the same role. The role is the base; the override stores only
  the difference. The owner always holds every permission and cannot be limited.
- **Acceptance:** Given a role without `payments.refund`, when its member sends a
  refund request, the server returns 403 and no refund is recorded. Given two staff on
  the same role, when the owner removes a permission from one of them, the other keeps
  it and the first loses it.
- **Priority:** must-have

### FR-042 — Staff are assigned to venues

- **Role:** Manager
- **Behaviour:** A staff member has one or more venue assignments and one role.
  Their feed and reports are limited to assigned venues unless the role grants
  business-wide visibility.
- **Acceptance:** Given a waiter assigned only to the bar, when they open the
  board they see bar orders and cannot open restaurant orders even by URL.
- **Priority:** must-have

### FR-042a — Staff are assigned to a station, so orders reach the right person (client decision 2026-12-24)

- **Role:** Business Owner / Manager
- **Behaviour:** A preparation station is where an order line is made — Bar, Kitchen,
  Hotel Kitchen. The owner adds, renames and removes stations and assigns each staff
  member to the station(s) they work. A staff member with `order.read.station` sees on
  the board only the orders that carry a ticket for one of their stations — bar orders
  reach the bartender, food orders reach the kitchen. A person may cover several
  stations. A station worker with no station assigned sees nothing (fail closed).
- **Acceptance:** Given a bartender assigned to the Bar station and a cook assigned to
  the Kitchen station, when a guest orders a drink and a meal, the bartender's board
  shows the drink ticket and the cook's board shows the food ticket. Given a station
  with menu items still pointing at it, removing it is refused until they are moved.
- **Priority:** must-have

### FR-043 — Staff invites and deactivation

- **Role:** Manager
- **Behaviour:** Inviting staff sends a one-time expiring link. Deactivation
  immediately blocks sign-in, revokes sessions, and preserves historical actions.
- **Acceptance:** Given a deactivated staff member with an active session, their
  next request is rejected and they are signed out.
- **Priority:** must-have

### FR-044 — Shifts define who is on duty

- **Role:** Manager
- **Behaviour:** A shift assigns staff to a venue for a period. Only staff on an
  active shift appear in the station board's assignment list.
- **Acceptance:** Given no staff on shift for the bar station, when an order is
  accepted for it, the order is still queued and the platform warns nobody is
  assigned.
- **Priority:** should-have

**Tasks and shift checklists (TSK)**

### FR-045 — Manager creates checklists

- **Role:** Manager
- **Behaviour:** A checklist is a named set of tasks scoped to a venue, optionally
  recurring daily (open/close). Tasks have a title and optional instructions.
- **Acceptance:** Given a daily checklist, when a new day starts, a fresh instance
  exists with all tasks unticked and the previous day's record retained.
- **Priority:** must-have

### FR-046 — Staff complete tasks with timestamps

- **Role:** Staff
- **Behaviour:** Staff tick tasks; the platform records who and when. A task may
  carry a note or photo.
- **Acceptance:** Given a ticked task, when the manager opens the day's checklist,
  the staff name and exact timestamp are shown and the task cannot be unticked by
  another staff member.
- **Priority:** must-have

### FR-047 — Manager can assign a one-off task

- **Role:** Manager
- **Behaviour:** A single task may be assigned to one staff member with a due
  time, separate from checklists.
- **Acceptance:** Given an assigned one-off task, when that staff member signs in
  it appears in their list and not in others'.
- **Priority:** should-have

**Inventory (INV)**

### FR-048 — Item stock levels with low-stock alerts

- **Role:** Manager
- **Behaviour:** An item may be stock-tracked with a quantity and threshold.
  Selling it decrements stock by the ordered quantity; crossing the threshold
  raises an alert to manager roles.
- **Acceptance:** Given stock 3 and threshold 1, when 3 are sold the item shows 0,
  is marked unavailable, and one low-stock alert is recorded.
- **Priority:** must-have

### FR-049 — Manual stock adjustments are audited

- **Role:** Manager
- **Behaviour:** Stock may be adjusted with a reason (delivery, wastage, count
  correction), recording actor, delta and reason.
- **Acceptance:** Given a wastage adjustment of −2, the history shows actor,
  timestamp, delta and reason, and the sales report does not count it as a sale.
- **Priority:** must-have

### FR-050 — Out-of-stock items cannot be ordered

- **Role:** Platform
- **Behaviour:** A tracked item at zero is hidden or marked sold out and the server
  rejects any order containing it.
- **Acceptance:** Given a zero-stock item, when a customer submits an order with
  it, the server rejects the line and tells the customer it is unavailable.
- **Priority:** must-have

**Court and resource bookings (BKG)**

### FR-051 — Bookable resources with time slots

- **Role:** Customer, Manager
- **Behaviour:** A court has operating hours, slot length and hourly price with
  optional peak/off-peak. Customers see free slots and book a duration, paying
  online or at the venue.
- **Acceptance:** Given Court A booked 18:00–20:00, when another customer views
  19:00 the slot is unavailable and submission is rejected.
- **Priority:** must-have

### FR-052 — Double booking is impossible

- **Role:** Platform
- **Behaviour:** Slot reservation is atomic; two simultaneous bookings for the same
  slot yield exactly one success.
- **Acceptance:** Given two concurrent booking requests for one slot, exactly one
  succeeds and the other receives a clear rejection.
- **Priority:** must-have

### FR-053 — Bookings appear on staff boards

- **Role:** Front Desk / Manager
- **Behaviour:** Upcoming bookings list for staff with customer name, phone, slot
  and payment state.
- **Acceptance:** Given a booking for today, when front desk opens bookings, it is
  listed and can be checked in.
- **Priority:** should-have

**Loyalty and bonuses (LYL)**

### FR-054 — Loyalty points accrue on orders

- **Role:** Platform
- **Behaviour:** A business defines a points rule (e.g. 1 point per ₦100) and a
  redemption rate. Points accrue to registered customers after completion.
- **Acceptance:** Given a ₦10,000 completed order by a registered customer at 1
  point per ₦100, 100 points are credited exactly once.
- **Priority:** should-have

### FR-055 — Discount codes with limits

- **Role:** Manager
- **Behaviour:** A code has type (percentage or fixed), value, minimum spend,
  validity window, total usage cap, per-customer cap and optional venue scope.
- **Acceptance:** Given a code capped at 10 uses, when the 11th use is attempted
  it is rejected and the total unaffected.
- **Priority:** must-have

### FR-056 — Discounts are validated server-side

- **Role:** Platform
- **Behaviour:** A code is re-validated at payment time; an expired or exhausted
  code invalidates the discount and the customer is told before paying.
- **Acceptance:** Given a code that expires between cart and payment, when the
  customer pays, the server re-applies the total without the discount and
  reinitialises payment instead of charging the discounted amount.
- **Priority:** must-have

**Reporting (RPT)**

### FR-057 — Owner dashboard across venues

- **Role:** Business Owner
- **Behaviour:** Sales, order counts, average order value, commission paid,
  payouts, top items and outstanding unpaid orders, filterable by venue and date
  range, with a consolidated total.
- **Acceptance:** Given two venues with sales, when the owner views the
  consolidated report, totals equal the sum of venue sales with no double counting.
- **Priority:** must-have

### FR-058 — Reports separate cash from online

- **Role:** Business Owner
- **Behaviour:** Reports distinguish online-paid, cash-paid and unpaid totals so
  the owner can reconcile the till against the platform.
- **Acceptance:** Given a day with both cash and online sales, cash, online and
  unpaid appear as separate totals.
- **Priority:** must-have

### FR-059 — Staff activity report

- **Role:** Manager
- **Behaviour:** Orders accepted, tasks completed, refunds issued and cancellations
  per staff member for a period.
- **Acceptance:** Given staff activity, each action is attributed to the acting
  user with a timestamp.
- **Priority:** should-have

**Super admin (ADM)**

### FR-060 — Platform dashboard

- **Role:** Platform Super Admin
- **Behaviour:** Total businesses, active/suspended, gross processed volume,
  commission earned, payouts pending and failed, open signup requests.
- **Acceptance:** Given several businesses, commission earned equals the sum of
  commission ledger entries across all businesses.
- **Priority:** must-have

### FR-061 — Commission overrides per business

- **Role:** Platform Super Admin
- **Behaviour:** A business-specific commission schedule supersedes the platform
  default and is recorded with actor and time.
- **Acceptance:** Given an override of 3%, when that business settles an order 3%
  is charged while other businesses keep theirs.
- **Priority:** must-have

### FR-062 — Audit log is immutable

- **Role:** Platform
- **Behaviour:** Every privileged action (business status, commission change,
  payout approval, role change, refund) writes an audit record with actor,
  action, target, before/after and timestamp. Records are not editable or
  deletable through the application.
- **Acceptance:** Given a commission change, the audit log shows old and new
  values and the acting user.
- **Priority:** must-have

**Notifications (NTF)**

### FR-063 — Customer order status page

- **Role:** Customer
- **Behaviour:** A reference-based status page shows live order status and works
  without an account, updating without manual refresh.
- **Acceptance:** Given an order moved to ready, when the customer has the status
  page open, the change appears within 10 seconds without interaction.
- **Priority:** must-have

### FR-064 — Customer web push is best-effort, not guaranteed

- **Role:** Customer
- **Behaviour:** The customer may opt into web push for "order ready". The
  platform must not depend on it: the status page is authoritative and the UI
  must not promise notifications on unsupported browsers.
- **Acceptance:** Given an iPhone Safari user who has not installed the site, the
  platform explains notifications are unavailable and the status page remains the
  source of truth.
- **Priority:** should-have

**Resilience (RES)**

### FR-065 — Staff actions queue when offline

- **Role:** Staff
- **Behaviour:** The staff app retries queued actions when connectivity returns,
  preserving order and resolving conflicts in favour of the server with a visible
  message.
- **Acceptance:** Given a waiter who accepts an order offline, when connectivity
  returns, the acceptance is applied once and any rejected action is reported.
- **Priority:** should-have

### FR-066 — Customer account keeps order history and saved details

- **Role:** Customer (registered)
- **Behaviour:** A person can create an account with name, phone, email and password
  (name and phone required). A signed-in customer's paid orders appear in
  `/account` history permanently, across reloads and sign-outs. The account sees only
  businesses the customer has ordered from - there is no public directory. A guest
  order placed just before sign-up is attached to the new account when the browser
  holds its status token. The guest `localStorage` history (6 hours, clearable) is
  separate and unaffected.
- **Acceptance:** Given a signed-in customer who places a paid order, the order
  appears in their history; given two accounts, one cannot see the other's orders;
  given a guest order and a sign-up with its status token, the order is linked
  (AC-1 to AC-7 in `docs/customer-account-spec.md`).
- **Priority:** must-have (2026-12-24 owner request)

### FR-067 — Customer email verification is a soft notice, not a gate

- **Role:** Customer (registered)
- **Behaviour:** A new account is usable immediately and starts unverified. The
  account dashboard shows an "Email not verified" notice with a button to send a
  verification link (24 hours, single use, one open per email). Using the link marks
  the email verified and the notice disappears. Nothing is blocked while unverified:
  ordering and history work.
- **Acceptance:** Given a new customer, the dashboard shows the notice; after the
  emailed link is opened, the auth user has `email_confirmed_at` set and the notice is
  gone; given an unverified customer, they can still place an order.
- **Priority:** should-have (2026-12-24 owner decision)

---

## Non-functional requirements

| ID | Area | Requirement | Measure |
|---|---|---|---|
| NFR-001 | Performance | Customer menu and staff board load fast on Nigerian mobile data | p95 TTFB < 1.5 s on Fast 3G; board first paint < 2 s |
| NFR-002 | Security | Permissions enforced server-side on every protected route | 100% of permission checks covered by automated tests |
| NFR-003 | Security | Tenant isolation has no bypass | automated cross-tenant suite passes with zero leaks |
| NFR-004 | Integrity | Money is never floating point | all money stored as integer minor units; no float in any money path |
| NFR-005 | Integrity | Webhooks verified and idempotent | replay test with 3 identical webhooks credits once |
| NFR-006 | Accessibility | Customer ordering usable by keyboard and screen reader | no critical axe violations on menu and checkout |
| NFR-007 | Availability | Ordering does not fail silently | connection loss shows an explicit banner and queues actions |
| NFR-008 | Compliance | NDPR obligations met | privacy policy published; export and deletion path documented |
| NFR-009 | Mobile | Customer flow works on iOS Safari and Android Chrome | manual test pass on both, documented |
| NFR-010 | Observability | Money and auth failures traceable | every ledger entry and failed auth logged with correlation id |

---

## Workflows and business rules

### Fulfilment statuses

```
new ──▶ accepted ──▶ preparing ──▶ ready ──▶ served ──▶ completed
 │          │            │
 └──▶ rejected (reason, from new/accepted)
              └──▶ cancelled (reason, from accepted/preparing/ready)
```

### Payment statuses

```
pending_payment ──▶ paid
       │              └──▶ refunded | partially_refunded
       └──▶ cancelled (abandoned before payment; no money moved)

(online-only, client decision 2026-12-22: the old `unpaid --▶ paid (cash)` path is retired)
```

### Business rules

1. **The server is the authority** for prices, totals, permissions, stock and
   payment state. No client-supplied value is trusted.
2. **Money is integer minor units (kobo).** No floating point in any money path.
3. **Commission** = a flat 2.5% of an online order's commissionable value, capped at
   ₦5,000. Cash = ₦0. Configurable per business (client decision 2026-12-22).
4. **Gateway fee is borne by Village Headmaster**, taken from its commission. It
   never reduces the amount credited to a business, and the business never sees it
   as a deduction. Commission is computed on the commissionable value, not on
   gross-minus-gateway. Platform net margin is recorded per order (FR-031a) so a
   loss-making order is visible rather than silent.
5. **Commissionable value excludes tax and service charge** and is calculated
   after discounts — the platform never charges commission on tax.
6. **Reserve** = 0 by default (off, client decision 2026-12-22); a business may
   opt in with a non-zero `reserve_pct_bps`, held 7 days then released.
7. **Payout** requires available balance ≥ ₦5,000, settled (T+1) funds, and no
   open dispute on the business.
8. **An order may only be placed on an active service point.**
9. **A tracked item at zero stock cannot be ordered.**
10. **Rejecting or cancelling requires a reason.**
11. **A paid order that is cancelled must produce a refund ledger entry.**
12. **A business must always retain at least one role with `business.manage`.**
13. **Sessions auto-close after the configured idle period.**
14. **VHM attribution cannot be removed by any business.**
15. **Cash orders never generate commission but must still be recorded.**
16. **The customer service fee defaults to ₦50 flat**, is shown as its own line,
    is configurable per business (including to zero), and is **never** included in
    the commissionable base.
17. **A business is never charged the Paystack gateway fee.** If a gateway charge
    exceeds the platform's margin on that order, the loss is Village Headmaster's.

---

## Data and integrations

| Entity / service | Purpose | Owner | Sensitive data |
|---|---|---|---|
| businesses | tenant, branding, commission override | VHM | no |
| venues | operating unit, QR token | business | no |
| service_points | table / room / court a guest can name | business | no |
| menu_categories, menu_items, variants, modifier_groups | catalogue | business | no |
| orders, order_items, order_sessions | purchase record | business | yes — customer name/phone |
| order_tickets | per-station split | business | no |
| wallets, ledger_entries | money record | VHM + business | yes — financial, immutable |
| payouts | settlement to business | VHM | yes — financial |
| staff, roles, permissions, shifts | access control | business | yes — personal data |
| checklists, checklist_items, tasks | operations | business | no |
| stock_levels, stock_adjustments | inventory | business | no |
| resources, bookings | court / room hire | business | yes — customer name/phone |
| customers, loyalty_points, discount_codes | identity and marketing | business | yes — personal data |
| users | platform auth | VHM | yes — credentials, personal data |
| audit_log | accountability | VHM | yes — actor data |
| signup_requests | onboarding | VHM | yes — business contact data |

**Third-party services.**

| Service | Purpose | Owner | If unavailable |
|---|---|---|---|
| Paystack | online payment, transfers | VHM (merchant of record) | online payment disabled; cash and staff orders continue with a visible banner |
| Supabase | Postgres, auth, storage, realtime | VHM | platform unavailable; status page published |
| Vercel | hosting | VHM | platform unavailable |
| Email provider (to confirm) | invites, receipts, approvals | VHM | invites and emails queue and retry |
| Web push service | staff and customer push | VHM | status pages and boards still work by polling |

---

## Deployment constraints

- Runtime and exact version: Node.js **24.x LTS** declared, but Vercel currently
  builds on **26.15.0** because `engines: ">=24.22.1"` permits it. Nothing depends
  on 24 specifically; pin to `24.x` if a dependency ever requires it.
- Framework and compatible version: **Next.js 16** App Router (note: 16 renamed
  `middleware.ts` to `proxy.ts`), TypeScript strict.
- Database engine and version: **PostgreSQL 15+** via **Supabase**.
- Hosting type and web server: **Vercel** serverless; no long-running process.
- Shell access: no; automation via CI and migrations.
- Background jobs: no persistent worker on Vercel hobby — use Vercel Cron or a
  database-scheduled queue.
- Frontend build location: Vercel build pipeline.
- Payment callback reachability: webhook endpoint publicly reachable over HTTPS;
  local development uses a tunnel.
- Storage and email: Supabase Storage for menu images; transactional email via a
  provider to be confirmed.
- **Tenant URLs are path-based at launch:** `order.vhm.ng/<slug>`. This requires no
  DNS work per tenant and has no practical tenant ceiling, which matters because
  onboarding a business must not depend on an engineer editing DNS.
- **Host-based resolution is retained** in the resolver so that a subdomain
  (`<slug>.order.vhm.ng`) or a custom domain (`order.zemasbar.com`) can be enabled
  per business later without rewriting routing. Whichever URL is canonical, the
  others 301-redirect to it (FR-002a).
- **Vercel rejects unknown hostnames at its edge** before the request reaches the
  application, so host-based resolution can only be exercised once a hostname is
  attached to the project. This is why isolation tests run over the path form
  locally and over real hosts only after a domain is attached.
- `vhm.ng` and `www.vhm.ng` belong to the company landing page, and
  `community.vhm.ng` to the property platform. The orders platform must never claim
  them; the resolver returns `unknown` for those hosts.

---

## Acceptance criteria

### AC-001 — A guest can order and pay online

- **Given** an active table, a valid cart, name and phone
- **When** the customer pays through Paystack and the verified webhook arrives
- **Then** the order becomes `paid` exactly once, the fulfilment track is
  unaffected, and the wallet ledger contains `order_payment`, `gateway_fee` and
  `commission` entries that sum correctly.

### AC-002 — Cross-tenant access is denied

- **Given** a signed-in manager of business A
- **When** they request an order, wallet or staff record of business B
- **Then** the server responds 404 with no fields from B, and the attempt is logged.

### AC-003 — Cash order records with zero commission

- **Given** a waiter records a cash order at the bar
- **When** the order is saved and completed
- **Then** the order is `paid`/cash, commission is ₦0, the ledger has no
  commission entry, and the sale appears in the owner's cash report.

### AC-004 — Wallet reconciles

- **Given** any business over any period
- **When** all ledger entries are summed
- **Then** the sum equals available balance plus held reserve exactly to the kobo,
  and no ledger entry has been modified.

### AC-005 — Inactive service point rejects ordering

- **Given** a table staff have not activated
- **When** a customer submits an order for it
- **Then** the server rejects the order and the customer sees "ask staff to open
  this table".

### AC-006 — Station routing splits an order

- **Given** an accepted order containing food and drinks
- **When** tickets are generated
- **Then** the kitchen board shows only food and the bar board shows only drinks.

### AC-007 — VHM can provision a business without touching the database

- **Given** an approved signup request
- **When** super admin provisions it
- **Then** the business, owner and preset roles exist, and the owner can sign in
  and place a test order end to end.

---

## Assumptions

| # | Assumption | Impact if wrong | Confirmed? |
|---|---|---|---|
| A1 | Paystack permits VHM to act as merchant of record and pay businesses out under standard terms | the whole money model is invalid; may require Split Payments or a licence | **no — must confirm** |
| A2 | Paystack settles to VHM at T+1 | instant payouts become unfunded lending | no |
| A3 | Nigerian gateway fee ≈ 1.5% + ₦100, capped ₦2,000 | commission margin assumptions change | no |
| A4 | Staff have Android phones; kitchen may have a cheap tablet | push unreliable on iOS without PWA install | partly |
| A5 | The first client accepts Paystack's gateway fee coming out of settlement | VHM loses money on orders below ~₦4,000 | no |
| A6 | Venue internet is adequate most of the time | offline queueing load rises significantly | no |
| A7 | Tax and service charge are not required at launch | must ship configurable and defaulted off | no |
| A8 | The first client accepts subdomain branding until custom domains ship | branding objection may block go-live | no |

## Open questions

| # | Question | Blocks | Status | Impact |
|---|---|---|---|---|
| Q1 | Does Paystack permit VHM to receive customer funds and pay out to businesses under its standard integration, or is Split Payments / a licence required? | **the entire payment, wallet and payout build** | **resolved 2026-12-11** | **Resolved.** VHM holds the required licence and this exact model is already live: `community.vhm.ng` takes customer money into VHM's Paystack account, credits a wallet, and pays users out on withdrawal through Paystack. Verified in source — `apps/web/src/app/api/wallet/withdraw/route.ts` creates `withdrawal_requests` and pays via Paystack recipient codes; `packages/core/src/marketplace.ts` computes the platform fee. **Not blocking.** Residual action (commercial, not technical): obtain Paystack's written confirmation of the arrangement for the compliance file before go-live. |
| Q2 | What VAT and service charge does the first client apply, and are menu prices inclusive or exclusive? | tax feature only | open | Deferred: model as per-venue configuration, defaulted off. Non-blocking — the schema and UI carry the fields; numbers are entered at go-live. |
| Q3 | What is the platform's legal entity name and registered address for the privacy policy and payment terms? | release documents | open | Deferred: the trading domains are known (`vhm.ng`, `villageheadmaster.ng`), but the registered company name and address for the privacy policy and merchant terms are still required. Non-blocking until the release gate. |
| Q4 | Who at the first client may issue refunds, and up to what amount without owner approval? | refund policy | open | Deferred: default is Manager and above, any amount, every action audited. Non-blocking. |
| Q5 | Does the first client need printed receipts at the counter? | receipt feature | deferred | Deferred: not in v1. Orders are viewable and emailable. Non-blocking. |
| Q6 | Should court bookings take online payment in v1, or pay-at-venue only? | bookings | open | Deferred: bookings work either way. Non-blocking — both paths are built. |
| Q7 | What commission applies to court bookings — same schedule as orders? | bookings / payments | open | Deferred: default is the same schedule applied to the booking value, excluding tax. Non-blocking. |
| Q8 | Does the first client run more than one legal business (separate companies for bar vs restaurant)? | tenancy shape | open | Deferred: if yes, the compound becomes two businesses and venues are split between them. Non-blocking — the model supports both without schema change. |

### Decisions taken during the build

These were open in the original discovery and were decided by the client as the product was
built. Recorded here because a decision made in conversation is not a decision until it is
written down.

| # | Decision | Date | Recorded as |
|---|---|---|---|
| D1 | **The kitchen only sees paid orders.** Fulfilment starts after payment is confirmed. | 2026-12-13 | FR-020a |
| D2 | **Payment timing is per business** — `before_kitchen` (default) or `at_completion`. | 2026-12-13 | FR-020b |
| D3 | **Cash at the table is allowed, but staff always records it.** A guest can never mark their own order paid. | 2026-12-13 | FR-020b |
| D4 | **Several parties at one table may each order and pay separately.** Paying one order releases only that order. | 2026-12-13 | FR-020c |
| D5 | **Add-on quantities are unlimited by default.** A per-option limit exists but defaults to 0 = no limit. | 2026-12-13 | FR-011 |
| D6 | **Add-ons attach per dish, not globally.** A group is attached to specific dishes; a drink offers none. | 2026-12-13 | FR-012 |
| D7 | **An add-on can be switched off** when stock runs out, and disappears from every dish offering it. | 2026-12-13 | FR-011 |
| D8 | **Platform service fee is a visible separate line**, stored on the order, never folded into prices. | 2026-12-13 | FR-025 |
| D9 | **A business is provisioned by VHM; no self-serve signup at launch.** | 2026-12-13 | FR-005 (still to build the request form) |
| D10 | **The platform must look finished, and this is now a tracked milestone.** No FR or NFR asked for interface quality; that omission is why the console is still prototype-styled. Appearance is owned by `milestones.md` **M5.5** (design system + console polish) and **M5.6** (customer experience). Decisions recorded in `design.md` → Visual design. | 2026-12-14 | M5.5, M5.6 |
| D11 | **Online-only ordering. The platform processes paid orders only.** Every order is created `pending_payment`, paid by Paystack, and only reaches the kitchen after the verified webhook marks it paid. Cash-at-table and `payment_timing` are retired. | 2026-12-22 | FR-020b |
| D12 | **Each venue chooses whether a QR scan asks for a table number** (`venues.ask_table_on_scan`, default true). Owner toggles it in Venue settings; when on, the venue page asks the guest to pick a table before ordering. | 2026-12-22 | FR-020d |
| D13 | **The QR code belongs to the VENUE, not the table.** One code per venue; the owner prints the same code many times and places it wherever guests are (tables, a court wall, a hotel reception desk). Scanning it opens that venue's menu; if the venue asks, a table-number popup appears and the answer is recorded on the order. A venue needs no tables to take orders. The old per-table QR is retired; a sticker printed before this decision still resolves to its venue. | 2026-12-24 | FR-015, FR-016, FR-020d |
| D14 | **Staff are assigned to a station, so orders reach the right person.** A bartender is assigned to the Bar station and a cook to the Kitchen station; the board shows each person only their station's tickets. The owner adds/renames/removes stations and assigns staff on a Stations screen. | 2026-12-24 | FR-042a |
| D15 | **Per-person permission overrides on top of the role.** The role is the base; the owner can add or remove individual permissions for ONE staff member at any time without affecting others on the same role. The owner always holds every permission and cannot be limited. | 2026-12-24 | FR-041 |
| D16 | **Signup asks which venue types the business has.** Checkboxes for restaurant, bar, basketball court and hotel; a compound business ticks every kind it runs, so the platform knows which venue kinds and permissions to set up. | 2026-12-24 | FR-005 |
| D17 | **Guests do not get an account; guest order history is per device.** The browser keeps the order status tokens it has seen and a "Your orders" screen lists them. The guest can clear that history at will, and it expires 6 hours after each order was placed (the lifetime is stated on the screen). Signed-in customers keep their history permanently. See `docs/guest-order-history.md`. | 2026-12-24 | FR-066 |
| D18 | **Customer accounts keep history and saved details only (for now).** One Supabase auth user per customer email, global; one `customers` row per business they have ordered from, linked by a new `customers.user_id`. No public directory - a customer sees only businesses they ordered at. **Name + phone are required at customer signup.** The account is usable immediately and starts **unverified**; the dashboard shows an "Email not verified" notice until the emailed link is used (verification does not block ordering). See `docs/customer-account-spec.md`. | 2026-12-24 | FR-066, FR-067 |
| D19 | **A business can be deleted by the platform admin (not only suspended), and an invitation can be deleted (not only revoked).** Business delete cascades every tenant table; staff sign-in accounts and the platform audit log are kept (the audit row is unlinked from the deleted business). Business delete is refused while a payout is in flight. A staff invitation that was accepted cannot be deleted (it is the membership's provenance); pending/expired/revoked rows can. Both deletes require typing `DELETE` in a confirm dialog, re-checked server-side. See `docs/delete-business-and-invitation.md`. | 2026-12-25 | FR-003, FR-043, FR-062 |
| D20 | **A role can be created while inviting, and a member's role can be changed later.** No new preset is added (job titles are open-ended); instead the invite form offers "+ New role" (start from an existing role's permissions) when the actor holds `role.manage`, and each non-owner member gets a Role select + Change role. Changing role clears that person's per-person overrides (they are a difference against the old base). Assigning a role, inviting into one, or granting an override each refuse permissions the actor does not hold (same escalation rule as the role editor). Renaming a role renames it for everyone holding it, since the role is a live row. See `docs/role-assignment-flow.md`. | 2026-12-25 | FR-041, FR-043 |
| D21 | **Two-factor authentication for owner and staff accounts, off by default.** Switched on per account at `/console/security` (TOTP via Supabase); once a verified factor exists, every new session must complete `/console/mfa/challenge` before the console opens (the gate lives in `getConsoleContext`). Customer accounts are excluded. The console back link now points to the member's real home (dashboard for `report.sales`, otherwise the board), and a role that opens no console page shows an explanation instead of a 404 — so switching a member to a freshly-made role never locks them out. See `docs/console-nav-role-switch-and-2fa.md`. | 2026-12-27 | FR-041, FR-043, NFR-002 |
| D22 | **Bartender is a sixth preset role, and an existing hand-made Bartender is adopted rather than duplicated.** The default template is `menu.read`, `order.read.station`, `order.accept`, `order.prepare`, `order.ready`, `order.serve`, `stock.read`, `task.complete` — station-scoped (D14), no money permission. A migration creates it for every provisioned business; where a business already made its own "Bartender" (Dora's bar) the role is kept, the preset permissions it lacked are added without removing any, and it is marked as the preset, so no second role is needed. A station worker with no venue assignment is scoped by station alone (their board was otherwise empty). See `docs/bartender-preset-role.md`. | 2026-12-27 | FR-041, FR-042a |
| D23 | **A menu item is managed by clicking it, and permissions are labelled in plain language.** A dish used to be spread over four screens: added on `/console/menu`, variants on `/console/variants` ("standing on its own"), add-ons on `/console/addons`, stock on `/console/stock` — and `updateItemAction` existed with no screen calling it. Clicking an item now opens an in-place panel with Edit (name, price, description, category, station), Variants (add, rename, re-price, remove, make default), Add-ons (attach/detach groups), Stock (tracking + adjustments, only with `stock.adjust`) and Hide / delete (hide, archive, typed-confirm delete). Categories gain Edit (rename, reparent) and an Archive-or-delete control at the section foot. Deleting a category with items is refused with the count named (`ON DELETE RESTRICT`); its sub-categories are promoted to top level (`SET NULL`). Deleting an item that has stock history is refused by the append-only `stock_adjustments` trigger and the action says to archive instead; past orders survive a delete because `order_items` snapshots name and price with `item_id` `SET NULL`. `PERMISSIONS` becomes `Record<key, { label, description }>` and both editors (roles, staff) read it: the checkbox shows a plain-language label in bold (never the raw key, no dots — enforced by a test) with a one-sentence explanation underneath; the raw key stays as the field value and `data-permission`. See `docs/menu-management-and-permission-labels.md`. | 2026-12-27 | FR-010, FR-011, FR-041 |
| D24 | **Every console page gets a primary nav, a "related pages" strip, and no copy that names a screen without linking it.** The console had a phone tab bar and nothing else on a wide screen — the only links were whatever one page's author happened to add — so a waiter on a laptop could reach the board and "Take an order" and nothing else, and `/console` (the one page listing every destination) redirects a shift worker straight back to the board. `lib/console-links.ts` now holds `CONSOLE_PAGE_LABELS` (one name per page, so a link cannot be called "Extras" on one screen and "Add-ons availability" on the next), `CONSOLE_RELATED` (3–5 neighbours per page, ordered by what the work usually needs next) and `primaryNavFor` (the few pages used all day). Both the desktop header bar and the phone tab bar render the same list, permission-filtered by the same `canOpenConsolePage` the pages' own guards use, so neither can offer a link that 404s; the overview tab is dropped for a member who would be bounced from it. Every page ends with `<RelatedLinks>`, and every empty state that named another screen ("Add items on the menu screen first") now links to it — the Add-ons tab on a dish links to both `/console/addons` (build groups) and `/console/extras` (turn an option off). A board limited to a station or venue now says so, which is what makes an empty queue read as "nothing for the Bar yet" rather than "the platform is broken". The overview's "ask the owner to open Roles and permissions" links there when the member may open it. **Also fixed (2026-12-27, same day):** the first deploy of this broke every `/console/*` page with a 500 — `bottomNavIcon` was exported from a `'use client'` module and called from the server layout, and in Next every export of a client module is a client reference. `tsc`, the unit suite and `next build` all passed; the error only appeared on a request. The icon is now derived inside `ConsoleBottomNav`, and `lib/client-boundary.test.ts` fails if any server module ever calls a function exported from a client module. See `docs/console-navigation.md`. | 2026-12-27 | FR-041, NFR-002, NFR-006 |
| D25 | **Menu editing can be limited to a member's own station, several dishes can be deleted at once, and a whole group of dishes can be shown or hidden at a venue.** (1) `menu.edit` is business-wide, so Alex could not give Blessing the Bar menu without also handing her the Restaurant's. New permission `menu.edit.station` ("Edit the menu for their station") scopes editing to the items whose **station** is one the member is assigned - the owner says "Blessing works the Bar" once, on the staff screen. Categories, reordering and venue availability stay read-only for a station editor, because those move other stations' dishes; an item with no station is editable by nobody but a full editor (fail closed); every item-mutating action re-checks the loaded item's `station_id`, so posting another station's id is refused. Rules in `lib/station-scope.ts` (`menuEditScopeFor`, `canEditItemInScope`, `canEditCategories`), 17 unit tests. (2) `deleteItemsAction` deletes a ticked selection; it is a **partial success** - an item with `stock_adjustments` history is refused by the append-only trigger and skipped, reported with a reason, because one tracked dish must not block clearing a category. The bar counts the selection, asks to confirm, and derives the selection against the items still on screen so deleted ids cannot linger. (3) The availability screen groups the menu **by category** and **by station** and shows or hides a whole group at a venue in one press (`setVenueGroupVisibilityAction`); it writes the same per-item `venue_items` rows and keeps an existing venue price override. See `docs/station-scoped-menu-bulk-delete-and-venue-groups.md`. | 2026-12-28 | FR-010, FR-013, FR-041 |

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Paystack terms do not permit holding third-party funds | medium | **critical** | Confirm in writing before building the wallet; fall back to Split Payments or subscription-only |
| Payout float: paying out before T+1 settlement | medium | high | Payout only from settled funds; 7-day reserve |
| Chargeback after payout leaves VHM short | medium | high | 5% rolling reserve; refund requires balance; negative-balance policy documented |
| Commission below gateway fee on small orders | high | medium | Tiered schedule + business-bears-fee clause in the merchant agreement |
| iOS web push failure | high | medium | Live status page authoritative; WhatsApp in phase 2 |
| Tenant data leak via a missed server-side check | low | **critical** | Automated cross-tenant suite as a release blocker |
| Fake orders by QR sharing | medium | medium | Staff-activated service points |
| Staff never open the board | medium | high | Push + sound, plus a checklist item "board open" |
| Vercel has no persistent worker for realtime | medium | medium | Supabase Realtime or short polling; no websocket server dependency |
| Scope creep into hotel PMS / memberships | high | high | Explicit out-of-scope list; phase 2 backlog |

---

## Phase 2 backlog (deferred, recorded so it is not forgotten)

- Custom domains per business.
- Recipe / bill-of-materials inventory, wastage analytics.
- Court / gym memberships with recurring billing.
- WhatsApp notifications.
- Native mobile apps.
- Self-serve signup with billing.
- Page builder / custom CSS.
- Delivery dispatch and driver assignment.
- Accounting integrations.
- Multi-currency and multi-country tax.
- Hotel PMS integration (check-in, folio, charge-to-room).
- Printed thermal kitchen tickets.
