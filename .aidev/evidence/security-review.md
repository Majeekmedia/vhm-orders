---
project: VHM Orders
reviewed_at:
---

# Security review — VHM Orders

> Evidence of checks performed — **not** a guarantee. Never claim an application
> is "secure" because a review found nothing obvious.

## Scope reviewed

- Commit / branch:
- Components:
- Out of scope:

## Findings

> Every row needs all seven columns. `Critical`/`High` must reach
> `fixed+retested` before release.

| ID | Severity | Evidence | Component | Impact | Mitigation | Owner | Status |
|---|---|---|---|---|---|---|---|
| SEC-001 | | | | | | | open |

**Status values:** `open` · `mitigated` · `fixed` · `fixed+retested` · `accepted-risk`

## Threat coverage

| Area | Checked | Notes |
|---|---|---|
| Access control (incl. object-level) | | |
| SQL injection | | |
| XSS | | |
| CSRF | | |
| Session handling | | |
| Secrets exposure | | |
| Upload abuse | | |
| Payment verification / webhooks | | |
| Dependency risk | | |
| Logging (no sensitive data) | | |

## Authentication and authorisation tests

| Test | Result |
|---|---|
| Visitor cannot open admin dashboard | |
| Customer cannot edit another customer's address | |
| Customer cannot view another user's order by ID | |
| Support role cannot change prices | |
| Repeated failed logins trigger throttling | |
| Legitimate user can recover via reset flow | |

## Payment verification (if applicable)

- **Signature verified server-side:** yes / no / n-a
- **Amount + currency + reference compared:** yes / no / n-a
- **Duplicate event handling is idempotent:** yes / no / n-a
- **Browser redirect treated as proof of payment:** must be **no**

## Dependency review

dependencies review: YYYY-MM-DD

- Tool used:
- High/critical vulnerabilities found:
- Action taken:

## Backup review

backup review: YYYY-MM-DD

- Backup exists: yes / no
- Restore tested: yes / no — date:
- Where backups live:

## Accepted residual risks

> Any risk you accept must be explained in writing to the project owner.

| Risk | Why accepted | Owner sign-off |
|---|---|---|
| | | |
