---
status: draft            # draft | approved
approved_by:
approved_at:
project: VHM Orders
spec_version: 1
---

# Design — VHM Orders

> Answers *how*. Must agree with `requirements.md` and with
> `hosting-capability.md`. Record decisions and **why alternatives were
> rejected** — that is the part future-you will need most.

## Components

| Component | Responsibility | Depends on |
|---|---|---|
| | | |

## Data flow

Describe the path of a request from browser to database and back, including
where validation, authorisation and payment verification happen.

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web app
    participant D as Database
    participant P as Payment provider
    B->>W: POST /checkout
    W->>D: create pending order
    W-->>B: redirect to provider
    P->>W: webhook (signed)
    W->>W: verify signature + amount + reference
    W->>D: mark paid (idempotent)
```

## Routes

| Method | Path | Auth | Role | Purpose |
|---|---|---|---|---|
| GET | / | public | — | catalogue |
| GET | /products/{id} | public | — | detail |
| POST | /cart | session | customer | add item |
| POST | /checkout | session | customer | create order |
| POST | /webhooks/payment | signed | provider | confirm payment |
| GET | /admin | session | admin | dashboard |

## Data model

Entities, keys, constraints, and the deliberate deletion behaviour.

```
users(id, email UNIQUE, password_hash, role, created_at)
products(id, sku UNIQUE, name, price DECIMAL(12,2), status, created_at)
orders(id, user_id FK, order_number UNIQUE, total_amount DECIMAL(12,2), currency CHAR(3), status)
order_items(id, order_id FK, product_id FK, name_snapshot, sku_snapshot, unit_price DECIMAL(12,2), qty)
payments(id, order_id FK, provider, provider_ref UNIQUE, amount, currency, status, verified_at)
```

**Rules that must hold:**

- Money is `DECIMAL` (or integer minor units) — never floating point.
- Order items snapshot name/sku/price at purchase time so old invoices do not
  change when the catalogue changes.
- `payments.provider_ref` is unique — this is what prevents duplicate processing.

## Authentication

- Mechanism:
- Password hashing:
- Session handling and rotation:
- Reset token lifetime and one-time use:
- Cookie flags (Secure / HttpOnly / SameSite):
- MFA for privileged accounts:

## Authorisation

State the enforcement point. Hiding a link is not access control.

- Enforcement point (middleware / policy / guard):
- Role → permission matrix location:
- Object-level checks (can customer A read order B?):
- Direct-URL and API test plan:

## External services

| Service | Purpose | Trust model | Failure behaviour |
|---|---|---|---|
| Payment provider | collect money | verify signed webhook server-side | order stays `pending`, retry-safe |
| Email | notifications | | queued, retried |
| Storage | uploads | | |

## Failure handling

| Scenario | Expected behaviour |
|---|---|
| Product goes out of stock during checkout | order is refused with a clear message, no charge |
| Provider is slow / times out | order stays `pending`, idempotent retry allowed |
| Browser closes after redirect | webhook still confirms; user sees status on return |
| Webhook arrives twice | second event is a no-op (idempotent) |
| Customer tampers with order ID in URL | 404/403, no data leak |
| Migration fails mid-deploy | rollback path documented in release plan |

## Logging and observability

- What is logged (and what must never be logged):
- Where logs go, retention:
- How a failed payment is investigated:

## Deployment implications

Derived from `hosting-capability.md`, not from assumptions.

- Build steps and where they run:
- Migrations and who runs them:
- Scheduled tasks:
- File permissions:
- Anything the host cannot do, and the workaround:

## Rejected alternatives

> Required. Each entry: what was considered, why it was rejected.

### Rejected: separate SPA + API

**Why rejected:** the target host has no Node runtime and no process manager, so
a second deployable would need a paid platform. Server-rendered pages ship in
one artefact.

### Rejected: storing prices in the session

**Why rejected:** a customer could tamper with totals. The server must
recalculate from database prices on every request.

## Open technical questions

| # | Question | Blocks | Status |
|---|---|---|---|
| T1 | | | open |
