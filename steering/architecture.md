---
inclusion: always
---

# Architecture — VHM Orders

## Folder structure

```
project-root/
├── app/            # domain + HTTP handling
├── database/       # migrations, seeders, factories
├── resources/      # views, styles, scripts
├── routes/         # route definitions
├── tests/          # unit, integration, e2e
├── .aidev/         # this system: evidence, state
├── requirements.md
├── design.md
├── tasks.md
└── milestones.md
```

## Boundaries

| Layer | Owns | Must not |
|---|---|---|
| Controller | request validation, response | contain business math |
| Service / action | business rules, transactions | render HTML |
| Model / repository | persistence | know about HTTP |
| View / component | presentation | compute totals |

## Naming

| Thing | Convention | Example |
|---|---|---|
| Classes | PascalCase, singular | `OrderTotalCalculator` |
| Methods | camelCase, verb first | `recalculateForCart()` |
| Tables | snake_case, plural | `order_items` |
| Routes | kebab-case | `/order-history` |
| Tests | mirrors subject | `OrderTotalCalculatorTest` |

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
