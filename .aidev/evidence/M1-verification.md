# M1 Verification — Foundation

- **Requirement IDs:** FR-001
- **Environment:** <!-- local / staging / production-smoke -->
- **Browser(s):** <!-- Chromium 1xx, Firefox 1xx, WebKit -->
- **Date:**

## Tally

```
passed: 0 · failed: 0 · blocked: 0
```

## Results

| # | Test | Level | Expected | Actual | Status |
|---|---|---|---|---|---|
| 1 | | unit | | | |
| 2 | | integration | | | |
| 3 | | api | | | |
| 4 | | e2e | | | |

**Status values:** `passed` · `failed` · `blocked`

> Leave a cell blank until the test has actually been run. A prefilled `passed`
> is a fabricated result — see L-013. Delete unused rows rather than leaving an
> empty one behind.

## Blocked items

> A blocked test is not a pass. Each row must name what blocks it and who owns
> unblocking it.

| Test | Blocker | Owner | Impact |
|---|---|---|---|
| | | | |

## Evidence artefacts

| Artefact | Path |
|---|---|
| Screenshot (failure or key state) | |
| Playwright trace | |
| Console/network log | |
| Command output | |

## Permitted and forbidden actions tested

> A login success alone is not access-control evidence.

| Case | Role | Expected | Observed | Status |
|---|---|---|---|---|
| Direct URL to /admin | customer | denied | | |
| Another customer's order by ID | customer | denied, no data | | |
| Price/stock tampering in cart POST | customer | server recomputes | | |

## Reproduction steps for any failure

```
1.
2.
3.
```

## Root cause (if a failure exists)

- **Hypothesis:**
- **Evidence:**
- **Smallest fix:**
- **Regression test added:**
