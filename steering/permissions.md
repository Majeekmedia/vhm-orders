# Permissions — VHM Orders

> Autonomy means the agent completes **well-defined reversible** work without
> asking for every harmless edit. It never means irreversible, financial,
> security-sensitive or production actions happen unsupervised.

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
