/**
 * Give a business its own owner account, separate from the platform admin.
 *
 * ## The problem this fixes
 *
 * `admin@vhm.ng` was both the VHM platform admin **and** the owner of Zema. That made
 * every demo worthless: an account that can see everything proves nothing about whether
 * a real business owner is confined to their own data.
 *
 * It is also wrong in production terms. A platform operator should not be a member of a
 * customer's business. If they are, two things follow:
 *
 *   1. The customer cannot be told "nobody at VHM can see your staff's permissions",
 *      because one of them can.
 *   2. Revoking VHM's platform access does not necessarily revoke access to the business,
 *      and vice versa — two grants that should be independent become entangled.
 *
 * ## What this does
 *
 *   1. Creates a real owner account for the business, with a password.
 *   2. Makes it the business owner, in the Manager role.
 *   3. **Removes the platform admin's membership** of that business.
 *
 * Step 3 is the important one. Without it, the separation is cosmetic.
 *
 * ## Safety
 *
 *   - Refuses to remove the last owner of a business.
 *   - Refuses to leave a business with nobody who can manage it.
 *   - Idempotent: re-running does not create a second account or duplicate membership.
 *
 * Usage:
 *   node scripts/create-business-owner.mjs --slug zema --email owner@zema.test \
 *     --name "Zema Owner" --password "..." [--detach-admin admin@vhm.ng] [--apply]
 *
 * Without `--apply` it reports what it would do and changes nothing.
 */

import { loadEnv } from './lib/load-env.mjs';
import { requireBackup } from './lib/backup-gate.mjs';

loadEnv();

const { createClient } = await import('@supabase/supabase-js');

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};
const apply = args.includes('--apply');

const slug = arg('slug');
const email = arg('email').trim().toLowerCase();
const displayName = arg('name');
const password = arg('password');
/** Platform admin to remove from this business, if given. */
const detachAdminEmail = arg('detach-admin').trim().toLowerCase();

if (!slug || !email || !displayName || !password) {
  console.error(
    'Missing required arguments: --slug --email --name --password\n' +
      'Add --detach-admin <email> to remove a platform admin from the business.',
  );
  process.exit(1);
}

if (password.length < 12) {
  console.error('Password must be at least 12 characters.');
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

console.log('');
console.log('='.repeat(64));
console.log(apply ? 'CREATE BUSINESS OWNER — APPLY' : 'CREATE BUSINESS OWNER — DRY RUN');
console.log('='.repeat(64));

// ── Business ──────────────────────────────────────────────────────────────

const { data: business, error: businessError } = await db
  .from('businesses')
  .select('id, slug, name, status')
  .eq('slug', slug)
  .maybeSingle();

if (businessError) {
  console.error('Could not read the business:', businessError.message);
  process.exit(1);
}

if (!business) {
  console.error(`No business with slug "${slug}".`);
  process.exit(1);
}

console.log(`Business      : ${business.name} (/${business.slug}) · ${business.status}`);

// ── Manager role ──────────────────────────────────────────────────────────

const { data: managerRole } = await db
  .from('roles')
  .select('id, name, role_permissions ( permission )')
  .eq('business_id', business.id)
  .eq('name', 'Manager')
  .maybeSingle();

if (!managerRole) {
  console.error('That business has no Manager role. Provisioning is incomplete.');
  process.exit(1);
}

const managerPermissions = managerRole.role_permissions.map((row) => row.permission);
console.log(`Role          : ${managerRole.name} · ${managerPermissions.length} permissions`);

if (!managerPermissions.includes('business.manage')) {
  console.error(
    'The Manager role cannot manage the business, so making this account the owner would\n' +
      'leave nobody able to administer it. Fix the role first.',
  );
  process.exit(1);
}

// ── Existing memberships, for the safety checks ───────────────────────────

async function membersOfBusiness() {
  const { data } = await db
    .from('business_members')
    .select('id, user_id, is_owner, status, display_name')
    .eq('business_id', business.id);
  return data ?? [];
}

const before = await membersOfBusiness();
const ownerEmails = [];
for (const member of before) {
  const { data: user } = await db.auth.admin.getUserById(member.user_id);
  ownerEmails.push({
    ...member,
    email: user?.user?.email ?? '(unknown)',
  });
}

console.log('');
console.log('--- current members ---');
for (const member of ownerEmails) {
  console.log(
    `  ${member.email.padEnd(30)} owner=${String(member.is_owner).padEnd(5)} status=${member.status}`,
  );
}

const otherOwners = ownerEmails.filter((member) => member.is_owner && member.email !== email);
console.log('');
console.log(`Owner accounts that will remain besides ${email}: ${otherOwners.length}`);

// ── Owner account ─────────────────────────────────────────────────────────

const { data: userList } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
const existingUser = (userList?.users ?? []).find(
  (user) => user.email?.toLowerCase() === email,
);

console.log('');
console.log('--- plan ---');
console.log(`  ${existingUser ? 'reuse' : 'create'} account : ${email}`);
console.log(`  make owner of    : ${business.name}`);
if (detachAdminEmail) {
  console.log(`  remove from business : ${detachAdminEmail} (platform admin, not an owner)`);
}

if (!apply) {
  console.log('');
  console.log('DRY RUN — nothing was changed. Re-run with --apply.');
  process.exit(0);
}

requireBackup('before-create-business-owner');

// ── Apply: account ────────────────────────────────────────────────────────

let ownerUserId = existingUser?.id ?? null;

if (ownerUserId === null) {
  const { data: created, error: createError } = await db.auth.admin.createUser({
    email,
    password,
    // The owner is created by a trusted operator with a known password; there is no
    // invitation email to confirm, and asking Supabase to send one hits its SMTP quota.
    email_confirm: true,
  });

  if (createError || !created.user) {
    console.error('Could not create the owner account:', createError?.message);
    process.exit(1);
  }
  ownerUserId = created.user.id;
  console.log(`  created account  : ${ownerUserId}`);
} else {
  // Reset the password so the operator knows a working credential.
  const { error: updateError } = await db.auth.admin.updateUserById(ownerUserId, { password });
  if (updateError) {
    console.error('Could not set the password on the existing account:', updateError.message);
    process.exit(1);
  }
  console.log(`  reused account   : ${ownerUserId} (password reset)`);
}

// ── Apply: membership ─────────────────────────────────────────────────────

const { data: existingMembership } = await db
  .from('business_members')
  .select('id, is_owner')
  .eq('business_id', business.id)
  .eq('user_id', ownerUserId)
  .maybeSingle();

if (existingMembership) {
  const { error } = await db
    .from('business_members')
    .update({ is_owner: true, status: 'active', role_id: managerRole.id, display_name: displayName })
    .eq('id', existingMembership.id);
  if (error) {
    console.error('Could not update the membership:', error.message);
    process.exit(1);
  }
  console.log('  updated membership : owner, active, Manager role');
} else {
  const { error } = await db.from('business_members').insert({
    business_id: business.id,
    user_id: ownerUserId,
    role_id: managerRole.id,
    display_name: displayName,
    status: 'active',
    is_owner: true,
  });
  if (error) {
    console.error('Could not create the membership:', error.message);
    process.exit(1);
  }
  console.log('  created membership : owner, active, Manager role');
}

// ── Apply: detach the platform admin ──────────────────────────────────────

if (detachAdminEmail !== '') {
  const admin = (userList?.users ?? []).find(
    (user) => user.email?.toLowerCase() === detachAdminEmail,
  );

  if (!admin) {
    console.error(`  ${detachAdminEmail} has no account, so nothing to detach.`);
  } else {
    const { data: adminMembership } = await db
      .from('business_members')
      .select('id, is_owner')
      .eq('business_id', business.id)
      .eq('user_id', admin.id)
      .maybeSingle();

    if (!adminMembership) {
      console.log(`  ${detachAdminEmail} is not a member — nothing to remove.`);
    } else if (adminMembership.is_owner) {
      /*
       * Refused: removing the *last* owner would orphan the business. If the new owner
       * has just been created, this cannot happen — but the check is written against
       * reality rather than against the expected path, because the expected path is
       * exactly what a bug changes.
       */
      const remainingOwners = (
        await membersOfBusiness()
      ).filter((member) => member.is_owner && member.user_id !== admin.id);

      if (remainingOwners.length === 0) {
        console.error(
          '  REFUSED: that account is the only owner. The business would become unadministrable.',
        );
        process.exit(1);
      }

      console.log(
        `  ${detachAdminEmail} is also flagged owner; removing the membership entirely ` +
          `(${remainingOwners.length} other owner(s) remain).`,
      );
    }

    const { error } = await db
      .from('business_members')
      .delete()
      .eq('id', adminMembership.id);

    if (error) {
      console.error('  Could not remove the platform admin membership:', error.message);
      process.exit(1);
    }
    console.log(`  removed from business : ${detachAdminEmail}`);
  }
}

// ── Verify ────────────────────────────────────────────────────────────────

const after = await membersOfBusiness();
const afterWithEmail = [];
for (const member of after) {
  const { data: user } = await db.auth.admin.getUserById(member.user_id);
  afterWithEmail.push({ ...member, email: user?.user?.email ?? '(unknown)' });
}

const { data: adminRows } = await db.from('platform_admins').select('user_id');
const adminIds = new Set((adminRows ?? []).map((row) => row.user_id));

console.log('');
console.log('--- final state ---');
for (const member of afterWithEmail) {
  const isPlatformAdmin = adminIds.has(member.user_id);
  console.log(
    `  ${member.email.padEnd(30)} owner=${String(member.is_owner).padEnd(5)} ` +
      `status=${member.status.padEnd(8)} platformAdmin=${isPlatformAdmin}`,
  );
}

const stillEntangled = afterWithEmail.filter((member) => adminIds.has(member.user_id));
console.log('');
if (stillEntangled.length > 0) {
  console.log(
    `WARNING: ${stillEntangled.length} platform admin still a member of this business: ` +
      stillEntangled.map((m) => m.email).join(', '),
  );
} else {
  console.log('Separation verified: no platform admin is a member of this business.');
}
console.log('='.repeat(64));
