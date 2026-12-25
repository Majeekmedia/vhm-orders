# Role assignment flow — create while inviting, change role later

- **Date:** 2026-12-25
- **Why:** Alex (Dora's bar) wanted to add a bartender and could not find a
  "Bartender" role, so he used Waiter. Roles are already fully custom per business
  (`/console/roles`: create, rename, edit permissions, copy, delete), but the flow
  around them had two gaps.

## The two gaps

1. **Invite form only listed existing roles.** No "create a role" path, so an unlisted
   job title meant picking the nearest preset.
2. **A member's role could not be changed after joining.** No action wrote
   `business_members.role_id` after acceptance. Deleting a role with staff on it says
   "Move them to another role first" — and nothing did, a dead end.

## What was built

### Create a role while inviting (`app/console/staff/actions.ts` `inviteStaffAction`)
- On the invite form's Role select there is now **"+ New role (e.g. Bartender)…"**
  (only when the actor holds `role.manage`).
- Choosing it reveals **New role name** and **Start from** (copy permissions from an
  existing role). Submit becomes "Create role and invite".
- Server applies the same save rules as the roles screen (`validateRoleName`,
  `checkRoleSave` in `lib/roles.ts`): name valid and free, and the actor may not create
  a role with permissions they do not hold.
- If the invitation insert fails, the just-created role is deleted (no orphan role).
  Duplicate invitations are checked **before** the role is created.

### Change a member's role (`setMemberRoleAction`)
- Each non-owner member row has a Role select + **Change role**.
- Refusals: owner row (owner holds everything), own row (no self-promotion/demotion),
  role from another business, role whose permissions the actor does not hold.
- A role change **clears that person's per-person permission overrides** — overrides are
  stored as the difference against the old base, so keeping them would silently mean a
  different grant. The confirm text warns before saving.
- Roles the actor cannot assign are listed disabled with the reason, not silently
  omitted.

### Escalation holes closed
- Inviting into an existing role now refuses a role holding permissions the actor lacks
  (`permissionsActorCannotAssign` in `lib/roles.ts`).
- The per-person permissions editor (`setMemberPermissionsAction`) now refuses
  `granted = true` overrides for permissions the actor lacks
  (`permissionsActorCannotGrant`). Removing a permission is still always allowed.

### Refactor (no behaviour change)
- `lib/roles.ts` gained `validateRoleName`, `permissionsActorCannotAssign`,
  `roleChangeEffect`, and the `NEW_ROLE_OPTION` sentinel (kept there, not in
  `lib/invitations.ts`, because that module imports `node:crypto` and the client form
  needs the sentinel).
- `lib/roles-server.ts` now holds the role-write helpers (`loadAllRoles`,
  `writeRolePermissions`, `createRoleWithPermissions`) shared by
  `app/console/roles/actions.ts` and `app/console/staff/actions.ts`.

## Not added on purpose

No **Bartender preset**. Presets are seeded into every business from
`PRESET_ROLES` in `lib/permissions.ts`; a restaurant with no bar would get a Bartender
role, the tests pin exactly the five documented presets, and job titles are open-ended.

## Renaming a role updates holders immediately

Everything reads the live `roles.name` (staff screen joins `roles(name)`, roles screen
reads the row). Nothing caches a role name in a session, token or member row. So
`/console/roles` → Edit **Waiter** → rename to **Bartender** changes what Alex and
Blessing see at once; the row keeps `is_preset = true` (still shows the Template chip).
It renames for everyone holding that role — at Dora's bar only Blessing does.

For station-based routing (D14), give the role `order.read.station` and assign Blessing
to the Bar station on `/console/stations`.

## Verification (actually run)

- `tsc --noEmit` clean; `npm run build` clean (client-secrets check clean).
- `npm run test` — 840 passed (52 files); new unit tests in `lib/roles.test.ts` and
  `lib/invitations.test.ts` (assignment escalation, role-change effect, role-name
  validation, invitee validation split, new-role sentinel).
- New DB test `tests/db/role-assign.test.ts` — 2 passed: `/console/staff` renders one
  role select per non-owner member and the "+ New role" option; a throwaway member
  moves role, overrides clear, and the old role then deletes. Throwaway tenant used;
  cleanup verified (no `zz-rolemove-*` / `zz-assignmember-*` users left; zema back to
  owner-only).
- Production browser (Playwright, 390px, zema test owner): role select options include
  "+ New role (e.g. Bartender)…" (value `__new_role__`); selecting it shows the name
  field and Start-from select; submit reads "Create role and invite"; no horizontal
  overflow (390/390). `member role selects: 0` for zema because its only member is the
  owner (control hidden for owners — expected).
- **Not browser-submitted:** clicking "Create role and invite" or "Change role" on
  production — that would write real data to the demo tenant. Both paths are covered by
  the DB test at the data level and were built to the same pure rules the role screen
  already tests.
