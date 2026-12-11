# Milestones — VHM Orders

> A milestone is a **vertical slice**: interface + server logic + data + tests.
> Only one milestone may be `in-progress`. A milestone is `done` only when its
> acceptance criteria pass **and** its evidence file exists on disk.

## Rules

1. Write the definition of done **before** starting.
2. If the work depends on an unresolved client decision, stop and ask.
3. Do not begin the next milestone because the previous one produced files.
4. Every `done` milestone must link a file under `.aidev/evidence/`.

---

### M1 — Foundation

- **Status:** todo
- **Requirements:** FR-001
- **Files:** config, DB connection, health check
- **Tests:** health endpoint 200; configuration loads from env
- **Review:** human confirms no secrets committed
- **Evidence:** .aidev/evidence/M1-verification.md
- **Acceptance:** app boots and reports its runtime versions

### M2 — Product catalogue and admin products

- **Status:** todo
- **Requirements:** FR-001
- **Files:** Product model, migrations, catalogue + detail views, admin CRUD
- **Tests:** unpublished product not purchasable; unique SKU enforced
- **Review:** human reviews validation rules
- **Evidence:** .aidev/evidence/M2-verification.md
- **Acceptance:** browse → detail → admin create/edit all work in the browser

### M3 — Customer accounts

- **Status:** todo
- **Requirements:** FR-002
- **Files:** auth controllers, routes, views, reset tokens
- **Tests:** register/login/logout; reset token single-use; rate limit on login
- **Review:** human reviews rate-limit and reset policy
- **Evidence:** .aidev/evidence/M3-verification.md
- **Acceptance:** full account journey works; direct URL to admin is denied

### M4 — Cart with server-side validation

- **Status:** todo
- **Requirements:** FR-003, FR-004
- **Files:** cart controller, session handling, totals service, tests
- **Tests:** totals recalculated from DB prices; quantity limits; stock check
- **Review:** human reviews money arithmetic
- **Evidence:** .aidev/evidence/M4-verification.md
- **Acceptance:** tampering with submitted price does not change the total

### M5 — Checkout and order creation

- **Status:** todo
- **Requirements:** FR-005
- **Files:** order/order_item migrations, checkout controller, snapshots
- **Tests:** pending order created before redirect; item snapshots immutable
- **Review:** human reviews order state rules
- **Evidence:** .aidev/evidence/M5-verification.md
- **Acceptance:** order appears in DB with correct totals and snapshots

### M6 — Payment integration and webhook verification

- **Status:** todo
- **Requirements:** FR-006, FR-007
- **Files:** payment service, webhook controller, idempotency guard, tests
- **Tests:** invalid signature leaves order unpaid; duplicate webhook is a no-op
- **Review:** **human must approve** payment logic changes
- **Evidence:** .aidev/evidence/M6-verification.md
- **Acceptance:** sandbox payment marks order paid exactly once

### M7 — Order history and admin order management

- **Status:** todo
- **Requirements:** FR-008, FR-009
- **Files:** customer order views, admin order screens, audit log
- **Tests:** customer cannot read another customer's order; admin actions logged
- **Review:** human reviews role matrix
- **Evidence:** .aidev/evidence/M7-verification.md
- **Acceptance:** object-level access denied in browser and via direct request

### M8 — Security, accessibility, responsive regression

- **Status:** todo
- **Requirements:** FR-002, FR-008, FR-009
- **Files:** fixes only
- **Tests:** full Playwright suite; axe scan; 320px/768px/1440px
- **Review:** human reviews the security evidence pack
- **Evidence:** .aidev/evidence/M8-verification.md
- **Acceptance:** no critical findings; core journeys pass at three widths

### M9 — Deployment preparation

- **Status:** todo
- **Requirements:** all
- **Files:** build config, deployment notes, env example
- **Tests:** production smoke tests on the live host
- **Review:** **human approves the release**
- **Evidence:** .aidev/evidence/M9-verification.md
- **Acceptance:** live site passes smoke tests; webhooks verified; rollback known
