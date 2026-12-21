# Permissions — VHM Orders

> Autonomy means the agent completes **well-defined reversible** work without
> asking for every harmless edit. It never means irreversible, financial,
> security-sensitive or production actions happen unsupervised.

## ⚠️ DATA SAFETY — the rule that overrides everything in this file

**The client has lost data to an agent before. This is the highest-priority rule in
the project.**

1. **Never delete, drop, truncate, or overwrite database data without explicit
   permission for that specific action.** Silence is not permission. An earlier
   approval is not permission for a later action.
2. **Always back up before any schema change OR any delete.** Use `npm run db:push`
   for migrations, which takes a verified backup first and **aborts the migration if
   the backup fails**. Do not run `supabase db push` directly. Every destructive
   script (`purge-test-orders`, `purge-test-data`, `create-business-owner`,
   `seed-demo-photos`, `seed-extras`) calls `requireBackup()` from
   `scripts/lib/backup-gate.mjs` before it writes: the gate takes a verified
   `backups/..._before-*.dump` and exits 1 if the backup fails. That is the rule as
   code, not a habit — do not bypass the gate.
3. **Before any DELETE or DROP, state exactly what will be destroyed, whether a
   backup exists, and how it would be recovered — then wait for a yes.**
4. **Destructive SQL against the live database requires the client's explicit
   consent in writing**, even when the row looks like test data.
5. **Backups contain customer personal data.** `backups/` is git-ignored and must
   stay that way. Never commit, paste, or print the contents of a dump.
6. **Never type a database password on a command line.** It lands in shell history
   and in the transcript. Scripts read `.env.local`.

The commands this covers, all of which must ask first:

```
supabase db reset          -- drops and recreates the entire database
DROP TABLE / DROP SCHEMA / TRUNCATE / DELETE without a precise WHERE
delete from ...            -- even with a WHERE, if it removes real rows
refresh / re-seed          -- when it overwrites existing rows
pg_restore into production -- without a fresh backup of the current state
```

## Autonomy setting for this project

- **Mode:** supervised during M1–M5, then accept-file-changes once the tenancy and
  authorisation tests are green.
- **Why:** M1–M5 build the tenant boundary, the permission layer and the order
  state machine. A wrong guess there is expensive to reverse. M8 (money) returns
  to supervised regardless of earlier progress.

## Low risk — proceed without asking

- Read any project file (except secret values, which are never echoed)
- `git status`, `git diff`, `git log`
- Run the established local unit test command
- Run the linter/formatter
- Create or edit files **inside the approved task's file list**

## Medium risk — proceed, but show the diff and test output

- Modify application files outside the immediate task file list
- Install or upgrade a dependency
- Change routes, middleware or config
- Create a migration (never run it against production data)
- Change a template/component used by more than one page

## High risk — explicit human approval, recorded in writing

- Delete files or drop tables/columns
- Any command touching production data
- Expose, print or commit a credential
- Change authentication, authorisation or payment logic
- Publish a release or push a tag
- Trigger an external transaction (real payment, email blast, SMS)
- Force-push, rebase shared branches, rewrite history

## Forbidden — never, under any autonomy mode

- Commit `.env`, keys, certificates, dumps of customer data
- Disable a failing test to make a suite pass
- Mark a blocked test as passed
- Edit `requirements.md` approval fields (`approved_by`, `approved_at`, `status`)
  — only a human approves requirements
- Edit `.aidev/evidence/security-review.md` findings back to `fixed+retested`
  without a retest

## Destructive command patterns

These always ask, regardless of autonomy mode:

```
supabase db reset           -- drops and recreates the database
supabase migration down     -- reverses a migration
DROP TABLE / DROP COLUMN / TRUNCATE / DELETE without a WHERE
npm publish
vercel --prod               -- releases to production
vercel env rm               -- removes a production secret
git push --force / git reset --hard / git clean -fd
git branch -D
paystack transfer create    -- a real money movement
any webhook replay against production
```

Also always ask: running any test that could touch a database whose identity has
not been confirmed as disposable.

## Interrupt and rollback

- **How to interrupt:** stop button in chat; Ctrl+C in the terminal
- **Rollback for code:** git revert on the branch; Vercel redeploy of the previous
  build
- **Rollback for data:** pre-migration backup restore into a disposable project
  first, verify, then decide. Never restore over production in one step
- **What is not rollback-able:** a sent Paystack transfer, an email already
  delivered, and anything a customer already saw. Treat those as permanent
- **How to roll back:** <!-- git restore <path>, git reset --soft HEAD~1 -->
- **What is NOT covered by rollback:** <!-- DB migrations, external calls, emails sent -->

## Secret handling

- Where secrets live: <!-- .env outside webroot -->
- How the agent proves config is correct **without** printing values:
  <!-- e.g. print only the key names, or a boolean "is set" check -->
