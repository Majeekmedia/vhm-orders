# Permissions — VHM Orders

> Autonomy means the agent completes **well-defined reversible** work without
> asking for every harmless edit. It never means irreversible, financial,
> security-sensitive or production actions happen unsupervised.

## Autonomy setting for this project

- **Mode:** <!-- supervised | accept-file-changes | approve-for-me -->
- **Why:** <!-- e.g. unfamiliar codebase during M1–M3, relaxed after M4 -->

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

Enumerate the forms that must always ask, for the tools in this project:

```
rm -rf          DROP TABLE        DROP COLUMN
TRUNCATE        git push --force  git reset --hard
npm publish     composer require  (with side effects)
```

## Interrupt and rollback

- **How to interrupt:** <!-- e.g. stop button in chat; Ctrl+C in terminal -->
- **How to roll back:** <!-- git restore <path>, git reset --soft HEAD~1 -->
- **What is NOT covered by rollback:** <!-- DB migrations, external calls, emails sent -->

## Secret handling

- Where secrets live: <!-- .env outside webroot -->
- How the agent proves config is correct **without** printing values:
  <!-- e.g. print only the key names, or a boolean "is set" check -->
