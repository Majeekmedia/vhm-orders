---
project: VHM Orders
human_approval:        # REQUIRED: the name of the person who approved release
approved_at:           # YYYY-MM-DD
release_version:
---

# Release checklist — VHM Orders

## Pre-release

- [ ] Client-approved requirements and acceptance criteria are current
- [ ] Critical user journeys pass in the browser
- [ ] Authentication, permissions, brute-force controls and payment verification are tested
- [ ] No secrets or private customer data are committed
- [ ] Hosting compatibility and production configuration are confirmed
- [ ] Database and file backups exist
- [ ] A **restore** has been tested
- [ ] Known limitations and accepted risks are documented
- [ ] Rollback responsibilities are clear

## Deploy runbook

1. Backup (DB + files) — record path/time:
2. Build assets — where:
3. Upload/release — method:
4. Env configuration — keys set (names only):
5. Migrations — command, who runs it:
6. Permissions/ownership:
7. SSL:
8. Scheduled tasks:
9. Payment webhooks — URL + secret configured:

## Smoke tests

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Home page | 200 | | |
| 2 | Login | works | | |
| 3 | Critical purchase journey | completes | | |
| 4 | Admin denies customer | 403/redirect | | |
| 5 | Webhook endpoint reachable | verified | | |

Smoke tests: pass / fail

## Rollback plan

- **Code rollback:** how, and how long it takes
- **Schema changes:** what a code rollback does **not** undo, and the forward fix
- **Files/uploads:** how they are preserved
- **External side effects:** payments already taken, emails already sent

## Handover pack

- [ ] System overview and architecture diagram
- [ ] Hosting and deployment runbook
- [ ] Environment variable **names** and where the owner manages them (no values)
- [ ] Admin setup and role descriptions
- [ ] Backup and restore instructions
- [ ] Known issues, maintenance schedule and support contact
- [ ] Third-party services and renewal responsibilities

## Definition of done

The agreed workflows work, critical tests pass, security risks are understood,
the owner can operate the system, and a responsible human has approved the
release.

## Sign-off

- **Approved by (human name):**
- **Date:**
- **Outstanding accepted risks:**
