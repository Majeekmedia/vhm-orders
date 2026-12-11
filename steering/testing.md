---
inclusion: always
---

# Testing rules — VHM Orders

## Commands

```bash
npm run test          # Vitest: units and integration
npm run test:e2e      # Playwright: critical journeys
npm run lint          # ESLint + typecheck
npm run test:all      # everything, in order
```

## Rules

- Use isolated test data and a disposable Supabase branch database. Never run
  destructive tests against live customer records.
- Report **passed, failed and blocked separately**. A blocked test is not a pass.
- Never disable, skip or weaken a test to make a suite green.
- Add a regression test for every confirmed bug **before** fixing it.
- Preserve failure artefacts (screenshot, trace, console and network log)
  **before** changing code.
- Unit-test the pure logic: totals, commission tiers, discounts, stock gates,
  order-state transitions, reserve release. These need no DOM and no database.
- Integration-test against a real Postgres — the idempotency and exclusion
  constraints cannot be proven against a mocked database.
- End-to-end only the critical journeys. Do not build a large e2e suite that takes
  ten minutes and gets skipped.

## Tests that must exist before their milestone closes

| Test | Proves |
|---|---|
| Three identical webhooks → credited once | idempotency (NFR-005) |
| Concurrent booking of one court slot → exactly one succeeds | exclusion constraint (FR-052) |
| Concurrent orders on the last stock unit → exactly one succeeds | row lock (FR-050) |
| Bar-scoped waiter requests a restaurant order by id → 404 | tenant and venue scope (FR-042) |
| Manager of business A requests business B wallet → 404, no fields | tenant isolation (AC-002) |
| Permission × route matrix | every permission is actually enforced (NFR-002) |
| Ledger sum equals available plus reserve | reconciliation (AC-004) |
| Posted price tampered in checkout → total unchanged | server authority (FR-014) |
| Cash order → no commission entry | commission rule (AC-003) |
| Commission ₦10,000 → ₦500; ₦100,000 → capped ₦2,000 | tiered schedule (FR-030) |

## Evidence format

Each verification record must contain a tally line:

```
passed: 12 · failed: 0 · blocked: 0
```

Blocked items must name a **Blocker** and an **Owner**. The G6 gate requires a real
tally and browser or HTTP evidence when the milestone text mentions auth, payment,
cart, admin or catalogue.

## What a passing build does not prove

A successful `npm run build` does not prove a customer can complete a workflow. The
gate treats build output as insufficient evidence for anything involving money,
permissions or a multi-step journey.

That requires a browser.
