---
inclusion: always
---

# Testing rules — VHM Orders

## Commands

```bash
# unit + integration
# end-to-end
# lint
```

## Rules

- Use isolated test data and a disposable database. Never run destructive tests
  against live customer records.
- Report **passed, failed and blocked separately**. A blocked test is not a pass.
- Never disable, skip or weaken a test to make a suite green.
- Add a regression test for every confirmed bug **before** fixing it.
- Preserve failure artefacts (screenshot, trace, console/network log) **before**
  changing code.
- Unit-test business rules: totals, discounts, stock, order-state transitions.
- API-test authentication, authorisation and request validation.
- End-to-end-test only the critical journeys.

## Evidence format

Each verification record must contain a tally line:

```
passed: 12 · failed: 0 · blocked: 0
```

Blocked items must name a **Blocker** and an **Owner**.

## What a passing build does not prove

A successful build command does not prove a customer can complete a workflow.
That requires a browser.
