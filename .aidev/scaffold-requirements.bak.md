---
status: draft            # draft | approved
approved_by:             # name of the human who approved — never an agent
approved_at:             # YYYY-MM-DD
project: VHM Orders
profile: nextjs-ts
---

# Requirements — VHM Orders

> **Source of truth.** Every design decision and every task traces back here.
> Do not invent a decision the client has not made. If something is unknown,
> put it in *Open questions* and say what it blocks.

## Project overview

What problem does this application solve? Who pays for it? How will the client
judge that it succeeded? (Observable outcomes only.)

**Problem:**

**Success measure:**

## Scope

### In scope (release 1)

-
-
-

### Out of scope (explicit exclusions)

> Required. A scope without exclusions is not a scope.

-
-
-

## Users and permissions

| Role | Can do | Must not do |
|---|---|---|
| Visitor | | |
| Customer | | |
| Support staff | | |
| Product manager | | |
| Administrator | | |

## Functional requirements

> One entry per requirement. ID · role · observable behaviour · acceptance
> criteria. A requirement is only useful if a developer and a tester could
> disagree about whether it was met.

### FR-001 — Visitors can view published products

- **Role:** Visitor
- **Behaviour:** Published products appear in the catalogue and open a detail
  page showing price, options and availability.
- **Acceptance:** Given an unpublished product, when a visitor opens its URL,
  it is not purchasable.
- **Priority:** must-have

### FR-002 — Customers can register and authenticate securely

- **Role:** Customer
- **Behaviour:** Registration creates an account; login and logout work;
  password reset uses a one-time expiring token.
- **Acceptance:** Given a valid reset token, the customer sets a new password
  once and the token cannot be reused.
- **Priority:** must-have

<!-- Copy the block above for each requirement. Delete unneeded examples. -->

## Non-functional requirements

| ID | Area | Requirement | Measure |
|---|---|---|---|
| NFR-001 | Performance | Product listing responds quickly under normal load | p95 < 800 ms |
| NFR-002 | Security | Permissions enforced server-side on every protected route | 100% of admin routes tested |
| NFR-003 | Accessibility | Core journeys usable by keyboard and screen reader | no critical axe violations |
| NFR-004 | Availability | Scheduled maintenance is announced and recoverable | documented window |

## Workflows and business rules

### Order statuses

```
pending ──▶ paid ──▶ fulfilled ──▶ completed
   │           │
   └──▶ failed └──▶ refunded
```

State the rules that govern transitions, who may trigger them, and what is
forbidden.

### Business rules

-
-

## Data and integrations

| Entity / service | Purpose | Owner | Sensitive data |
|---|---|---|---|
| customers | identity and account | | yes — personal data |
| products | catalogue | | no |
| orders | purchase record | | yes |
| payments | provider reference and status | | yes — financial |

**Third-party services:** name each one, what it does, who owns the account, and
what happens if it is unavailable.

## Deployment constraints

Be specific — these become hard design constraints.

- Runtime and exact version:
- Framework and compatible version:
- Database engine and version:
- Hosting type and web server:
- Shell access:
- Background jobs:
- Frontend build location:
- Payment callback reachability:
- Storage and email:

## Acceptance criteria

Project-level criteria for release. Requirement-level criteria live on each FR.

### AC-001 — Customer can complete a purchase

- **Given** a customer with a valid cart
- **When** they complete checkout and the provider confirms payment
- **Then** the order becomes `paid` exactly once, and they can see it in their
  order history

### AC-002 — Unauthorised access is denied

- **Given** a signed-in customer
- **When** they request another customer's order by changing the ID in the URL
- **Then** access is denied and no private details are exposed

## Assumptions

> Things we believe but the client has not confirmed. Do not let these become
> requirements silently.

| # | Assumption | Impact if wrong | Confirmed? |
|---|---|---|---|
| A1 | | | no |

## Open questions

> Anything that blocks design must be answered. If it is deliberately parked,
> add `Deferred: <non-blocking>` in Impact so the gate can tell the difference.

| # | Question | Blocks | Status | Impact |
|---|---|---|---|---|
| Q1 | Which payment provider? | payment milestone | open | |

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| | | | |
