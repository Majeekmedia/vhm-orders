---
inclusion: always
---

# Architecture — VHM Orders

## Folder structure

```
project-root/
├── app/
│   ├── (marketing)/          # www — platform landing and signup request
│   ├── (platform)/           # app subdomain — super admin console
│   ├── (tenant)/             # <slug> subdomain — customer, staff, manage
│   └── api/                  # webhooks, health, push subscribe
├── components/               # shared UI, theme, realtime client
├── lib/                      # policy, money, ledger, orders, payments, tenant
├── supabase/
│   ├── migrations/           # SQL, expand-first, with rollbacks
│   └── seed/                 # preset roles, dev fixtures
├── public/                   # sw.js, icons
├── tests/                    # unit, integration, e2e
├── .aidev/                   # evidence, state
├── requirements.md
├── design.md
├── tasks.md
└── milestones.md
```

## Boundaries

| Layer | Owns | Must not |
|---|---|---|
| `middleware.ts` | tenant resolution, auth redirect, coarse gate | make object-level decisions |
| Route handler / server action | input validation (Zod), calling policy, response | contain business maths inline |
| `lib/policy.ts` | **the only** permission decision | render, or assume the caller checked |
| `lib/money.ts` | all arithmetic on kobo | perform I/O |
| `lib/ledger.ts` | the only writer to `ledger_entries` | trust a caller-supplied balance |
| Service module (`lib/orders.ts` etc.) | business rules, transactions | render HTML |
| Data access | SQL and RLS-scoped queries | decide permissions |
| Component | presentation | compute a total or decide authorisation |

## Tenancy: the rule that governs every file

The tenant is resolved **once**, from the `Host` header, in `middleware.ts`, and
passed as a server-set context. It is never read from a query string, a form field
or a client-supplied header.

```
request → Host → slug → business_id → tenant context (server) → all queries scoped
```

If a function needs to know the tenant and it was not handed the context, that is
a bug. Do not look it up from the session in a leaf function — resolve once.

## Naming

| Thing | Convention | Example |
|---|---|---|
| React components | PascalCase, file matches | `OrderTicketCard.tsx` |
| Hooks | `use` prefix | `useOfflineQueue()` |
| Functions | camelCase, verb first | `recalculateOrderTotals()` |
| Server actions | verb + entity, `Action` suffix | `acceptOrderAction()` |
| Tables | snake_case, plural | `order_tickets` |
| Columns | snake_case, units in the name | `total_kobo`, `reserve_pct_bps` |
| Routes | kebab-case | `/manage/service-points` |
| Tests | mirrors subject, `.test.ts` | `money.test.ts` |
| Permission keys | `resource.verb` | `order.accept`, `payout.request` |

## Two rules a reviewer should always check

1. **Is there a permission key behind this action, and is `policy.can()` called on
   the server?** A route that renders only for managers is not protected.
2. **Does any money path use a float, a `parseFloat`, or a division that can
   produce a fraction of a kobo?** All money maths belongs in `lib/money.ts`.


## Error handling

- **Expected failures** (validation, not-found, forbidden): handled, logged at
  info, returned as a clear user-facing message.
- **Unexpected failures**: caught at the boundary, logged with context, generic
  message to the user, no stack trace or SQL shown.
- **Never** swallow an exception silently.

## Money

- Type: <!-- DECIMAL(12,2) or integer minor units -->
- Rounding rule:
- Single authority for totals: <!-- the service, never the browser -->
