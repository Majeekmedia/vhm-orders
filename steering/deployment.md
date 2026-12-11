---
inclusion: always
---

# Deployment — VHM Orders

Derived from `hosting-capability.md`. Do not assume root access, process
managers or binaries that have not been confirmed.

## Target

- Hosting type:
- Web server:
- Document root:
- Deploy method:

## Build

- Where assets are built:
- What is uploaded (and what is never uploaded):
- Env file location (outside web root):

## Migrations

- Run by:
- Backup taken before:
- Rollback behaviour:

## Scheduled tasks

| Task | Schedule | Command |
|---|---|---|
| | | |

## Smoke tests after deploy

- [ ] Home page 200
- [ ] Login works
- [ ] Critical purchase journey (sandbox or test product)
- [ ] Payment webhook reachable and verified
- [ ] Admin route denies a customer
- [ ] Logs show no new errors

## Rollback

- **Code:** how to revert to the previous release
- **Database:** what a code rollback does **not** undo
- **Files:** how uploads are preserved

## Maintenance

- Dependency update cadence:
- Backup schedule + where restores are tested:
- Who is responsible:
