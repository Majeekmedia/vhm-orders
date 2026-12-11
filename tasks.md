# Tasks — VHM Orders

> Each task is small enough to review, traces to at least one `FR-`, and states
> how it will be verified. **Files existing is not completion.** Only one task
> may be `in-progress`.

## Legend

| Field | Meaning |
|---|---|
| `Status` | `todo` · `in-progress` · `done` · `blocked` |
| `Requirements` | `FR-###` ids this task satisfies |
| `Files` | what is expected to change (keeps diffs honest) |
| `Verify` | the exact command/check that proves it works |
| `Evidence` | path to the artefact that recorded the result |
| `Depends` | task ids that must be done first |

---

### T-001 — Application foundation

- **Status:** todo
- **Requirements:** FR-001
- **Files:** `app/`, `.env.example`, health route
- **Depends:** —
- **Verify:** health endpoint returns 200; `php artisan about` (or equivalent) reports the correct versions
- **Evidence:**
- **Risk:** low

### T-002 — Products migration, model and validation

- **Status:** todo
- **Requirements:** FR-001
- **Files:** migration, model, request validation, factory
- **Depends:** T-001
- **Verify:** migration runs on a disposable DB; unique SKU violation is rejected by a test
- **Evidence:**
- **Risk:** medium

### T-003 — Customer registration and login

- **Status:** todo
- **Requirements:** FR-002
- **Files:** controllers, routes, views, auth tests
- **Depends:** T-001
- **Verify:** register → login → logout passes in the browser; wrong password rejected
- **Evidence:**
- **Risk:** medium

### T-004 — Password reset flow

- **Status:** todo
- **Requirements:** FR-002
- **Files:** reset controller, token table, mail, views
- **Depends:** T-003
- **Verify:** token works once, expires, and cannot be reused
- **Evidence:**
- **Risk:** medium

<!-- Continue: cart, checkout, payment, order history, admin, hardening -->

---

## Task dependency order

> Foundational work first. A dependent feature may not start before its task
> dependency is `done`.

```
T-001 ─▶ T-002 ─┬─▶ (catalogue UI)
                │
                ├─▶ T-003 ─▶ T-004
                │
                └─▶ (cart) ─▶ (checkout) ─▶ (payment) ─▶ (order history)
```
