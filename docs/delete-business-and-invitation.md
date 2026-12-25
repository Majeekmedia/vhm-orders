# Delete: invitations (staff console) and a whole business (platform admin)

- **Date:** 2026-12-25
- **Requested by:** client, in conversation
- **Status:** built, tested, deployed (commit `4b35ec2`)

## What was asked

1. "there was a mistake with the email [a staff invitation] ... there was no way to
   delete that mistaken one, only revoke" -> a real **delete** for an invitation row.
2. "even in the admin console there should be a way to **delete a business and all
   its data** aside from blocking / revoking. just ensure a confirm dialogue pops up
   to ensure no accidental deleting of anything."

## Delete invitation (staff console)

- `deleteInvitationAction` in `app/console/staff/actions.ts`.
- Guard: `staff.manage` (same as invite/revoke); scoped to the caller's business so a
  forged id from another tenant matches nothing.
- **Accepted invitations cannot be deleted** - they are the record of how a member
  joined. The action explains and points at disabling the member instead.
- Pending, expired and revoked rows can be deleted. Note a revoked row never blocked
  re-inviting anyway (the uniqueness index is partial: only `pending` rows count).
- **Confirm:** the row's Delete opens an inline confirm panel that names the email and
  asks the person to type `DELETE`; the submit button stays disabled until the word
  matches (`lib/destructive.ts`, `isDeleteConfirmed`). The server re-checks the word.

## Delete business (platform admin)

- `deleteBusinessAction` in `app/admin/actions.ts`. Guard: signed in + platform admin
  + MFA when enrolled (`platformGuard`), identical to suspend/activate.
- **What is erased:** every tenant-owned table cascades from `businesses`: venues,
  service points, stations, menu (categories/items/variants/modifiers), orders,
  order items, status events, payments, wallet + ledger entries, platform ledger
  entries, bank accounts, payouts, staff memberships, invitations, checklists, tasks,
  push subscriptions, short links, customers.
- **What is kept on purpose:**
  - **Sign-in accounts** (`auth.users`). A person may be an admin, a customer, or a
    member of another business; deleting identities from here would be a privilege
    mistake. The membership row goes, so `/console` says "no business linked".
  - **The platform audit log** (FR-062). Its `business_id` link is cleared by the FK;
    the row survives. The action writes an extra `business.delete` audit row (action,
    actor, counts erased) *before* deleting - if that write fails, nothing is deleted.
- **Refused while money is in flight:** if the business has a payout in `requested`,
  `approved` or `processing`, the delete is refused with a message pointing at the
  Payouts screen.
- **Confirm:** `DeleteBusinessControl` (`app/admin/delete-business.tsx`) is a native
  `<dialog>` modal (top layer, focus trapped, Escape cancels) that lists what will go
  and what is kept, and requires typing `DELETE`. Server re-checks the word.

## The database finding (why a migration was needed)

Live probes against the real schema showed every tenant table cascades cleanly - with
one exception: **`audit_log`**.

- `audit_log.business_id` is declared `on delete set null` (the platform keeps its
  record after the tenant is gone - `design.md`).
- But `audit_log_is_append_only()` refused **every** UPDATE, and a `set null` cascade
  is an UPDATE. So deleting any business that had ever been audited (i.e. every
  provisioned business) failed with `audit_log is append-only; corrections must be
  new rows`.

Probe results (throwaway `zz-probe-*` businesses only, never a real tenant):

| Fixture | Before migration |
|---|---|
| business only | deleted |
| business + venue + table + order + status events + ledger + platform ledger | deleted |
| business + wallet + released reserve hold | deleted |
| business + payout + ledger(payout_id) | deleted |
| business + stations + menu(station links) | deleted |
| business + roles + invitations | deleted |
| business + a single `audit_log` row | **REFUSED** |

### Fix: `20261241000000_audit_log_allow_business_unlink.sql`

Replaces the trigger function (additive, one function, no row touched). The one
permitted mutation is the cascade unlink:

- `UPDATE` where `old.business_id` is not null, `new.business_id` is null, the business
  no longer exists, and the row is otherwise byte-for-byte identical
  (`to_jsonb(new) - 'business_id' = to_jsonb(old) - 'business_id'`).
- Every other UPDATE is still refused (including a *manual* `business_id = null` while
  the business exists), and DELETE is still refused always. History is unlinked, not
  deleted.

Applied with `npm run db:push -- --label audit-log-business-unlink` (backup first:
`backups/vhm-orders_2026-12-25_09-27-33_audit-log-business-unlink.dump`).

## Verification (actually run)

- `tsc --noEmit` - clean.
- `npm run test` - 827 passed in 52 files (new `lib/destructive.test.ts`).
- `npm run build` - clean, secrets check clean.
- New DB test `tests/db/business-delete-cascade.test.ts` (3 tests) - pass: full tenant
  graph deleted, audit row kept with `business_id = null`, auth user kept, and audit
  edits/manual unlink/DELETE still refused.
- Existing append-only tests re-run and pass: `tests/db/schema.test.ts`,
  `tests/db/m8-money.test.ts` (15), `tests/db/m3-catalogue.test.ts`,
  `tests/db/m6-order-events-cascade.test.ts` (24).
- Real browser (Playwright, production, 360px): staff console shows the Delete buttons;
  the inline confirm opens, submit is disabled until `DELETE` is typed, Cancel fires no
  POST, no horizontal overflow (360/360).
- **Not done:** the admin console Delete dialog was not browser-verified because no
  admin login is available to the agent; the server action is covered only by code +
  DB cascade tests. Confirm it on the first admin sign-in.
