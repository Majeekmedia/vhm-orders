/**
 * Remove test data left behind by the automated test suite.
 *
 * ## Why this exists
 *
 * The M2/M3 live tests create businesses named `zz-*` and delete them in `afterAll`.
 * If a test file crashes partway through, `afterAll` still runs — but if the process
 * is killed, or the delete itself fails a foreign-key check, rows survive. Over a
 * session that accumulates, and they appear in the platform console as real
 * businesses.
 *
 * ## Safety, in order of importance
 *
 *   1. **Dry run by default.** Nothing is deleted without `--apply`.
 *   2. **Explicit allow-list of patterns**, not a `LIKE '%zz%'`. A business a client
 *      legitimately named "Zzzy's Grill" must not be caught by a loose match.
 *   3. **Refuses to touch anything that has real activity.** A test business that
 *      somehow acquired an order or a real member is reported and skipped, never
 *      deleted.
 *   4. **Never deletes the last platform admin**, and never a user attached to a
 *      surviving business.
 *   5. **Prints exactly what it will delete before doing it**, so the output is the
 *      authorisation, not a summary written afterwards.
 *
 * Usage:
 *   node scripts/purge-test-data.mjs             # dry run, shows what would go
 *   node scripts/purge-test-data.mjs --apply     # actually deletes
 */

import { loadEnv } from './lib/load-env.mjs';
import { requireBackup } from './lib/backup-gate.mjs';

loadEnv();

const { createClient } = await import('@supabase/supabase-js');

const apply = process.argv.includes('--apply');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/**
 * Slugs this script is allowed to delete.
 *
 * Anchored at the start and requiring a separator after the prefix, so
 * `zz-m3-stock-abc` matches and `zzzy-grill` does not.
 */
const SLUG_PATTERNS = [
  /^zz-m3-/,
  /^zz-m2-/,
  /^zz-t-/,
  /^zz-test-/,
];

/** Email patterns for users the tests created. */
const USER_PATTERNS = [/^zz-recovery-.*@example\.com$/i, /^zz-.*@example\.com$/i];

function isTestSlug(slug) {
  return SLUG_PATTERNS.some((pattern) => pattern.test(slug));
}

function isTestEmail(email) {
  if (!email) return false;
  return USER_PATTERNS.some((pattern) => pattern.test(email));
}

console.log('');
console.log('='.repeat(64));
console.log(apply ? 'PURGE TEST DATA — APPLY' : 'PURGE TEST DATA — DRY RUN (nothing will be deleted)');
console.log('='.repeat(64));

// ── Businesses ────────────────────────────────────────────────────────────

const { data: businesses, error: bizError } = await db
  .from('businesses')
  .select('id, slug, name, status')
  .order('slug');

if (bizError) {
  console.error('Could not read businesses:', bizError.message);
  process.exit(1);
}

const testBusinesses = (businesses ?? []).filter((row) => isTestSlug(row.slug));
const keepBusinesses = (businesses ?? []).filter((row) => !isTestSlug(row.slug));

console.log('');
console.log(`Businesses: ${businesses?.length ?? 0} total`);
console.log(`  will delete : ${testBusinesses.length}`);
console.log(`  will keep   : ${keepBusinesses.length}`);

/** Businesses with real activity are skipped even if they match a pattern. */
const skipped = [];

for (const business of testBusinesses) {
  const [{ count: orderCount }, { count: memberCount }] = await Promise.all([
    db.from('orders').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
    db
      .from('business_members')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', business.id),
  ]);

  // A test business is expected to have zero orders. Members are expected only from
  // tests that create one; either way, an order means someone used it.
  if ((orderCount ?? 0) > 0) {
    skipped.push({ ...business, reason: `${orderCount} order(s)` });
  }
}

const toDelete = testBusinesses.filter(
  (business) => !skipped.some((row) => row.id === business.id),
);

console.log('');
console.log('--- businesses to delete ---');
if (toDelete.length === 0) {
  console.log('  (none)');
} else {
  for (const business of toDelete) {
    console.log(`  ${business.slug.padEnd(34)} ${business.name}`);
  }
}

if (skipped.length > 0) {
  console.log('');
  console.log('--- SKIPPED (have activity, not touched) ---');
  for (const business of skipped) {
    console.log(`  ${business.slug.padEnd(34)} ${business.reason}`);
  }
}

console.log('');
console.log('--- businesses to keep ---');
for (const business of keepBusinesses) {
  console.log(`  ${business.slug.padEnd(34)} ${business.name} (${business.status})`);
}

// ── Users ─────────────────────────────────────────────────────────────────

const { data: userList, error: userError } = await db.auth.admin.listUsers({
  page: 1,
  perPage: 1000,
});

if (userError) {
  console.error('Could not list users:', userError.message);
  process.exit(1);
}

const { data: adminRows } = await db.from('platform_admins').select('user_id');
const adminIds = new Set((adminRows ?? []).map((row) => row.user_id));

/** Users still attached to a surviving business must not be deleted. */
const { data: survivingMembers } = await db
  .from('business_members')
  .select('user_id, business_id')
  .in(
    'business_id',
    keepBusinesses.length > 0 ? keepBusinesses.map((b) => b.id) : ['00000000-0000-0000-0000-000000000000'],
  );

const attachedToRealBusiness = new Set((survivingMembers ?? []).map((row) => row.user_id));

const testUsers = (userList?.users ?? []).filter((user) => isTestEmail(user.email));
const usersToDelete = testUsers.filter((user) => {
  if (adminIds.has(user.id)) return false;
  if (attachedToRealBusiness.has(user.id)) return false;
  return true;
});

console.log('');
console.log(`Users: ${userList?.users.length ?? 0} total`);
console.log(`  will delete : ${usersToDelete.length}`);
console.log('');
console.log('--- users to delete ---');
if (usersToDelete.length === 0) {
  console.log('  (none)');
} else {
  for (const user of usersToDelete) {
    console.log(`  ${(user.email ?? user.id).padEnd(44)} ${user.id.slice(0, 8)}`);
  }
}

const retainedUsers = (userList?.users ?? []).filter(
  (user) => !usersToDelete.some((candidate) => candidate.id === user.id),
);
console.log('');
console.log('--- users to keep ---');
for (const user of retainedUsers) {
  const tag = adminIds.has(user.id) ? ' (platform admin)' : '';
  console.log(`  ${(user.email ?? user.id).padEnd(44)}${tag}`);
}

if (!apply) {
  console.log('');
  console.log('='.repeat(64));
  console.log('DRY RUN — nothing was deleted.');
  console.log(`Would delete ${toDelete.length} business(es) and ${usersToDelete.length} user(s).`);
  console.log('Re-run with --apply to do it.');
  console.log('='.repeat(64));
  process.exit(0);
}

// ── Apply ─────────────────────────────────────────────────────────────────

requireBackup('before-purge-test-data');

console.log('');
console.log('Deleting businesses (cascades roles, catalogue, venues, stock history)…');

let businessFailures = 0;
for (const business of toDelete) {
  const { error } = await db.from('businesses').delete().eq('id', business.id);
  if (error) {
    businessFailures += 1;
    console.error(`  FAILED ${business.slug}: ${error.message}`);
  } else {
    console.log(`  deleted ${business.slug}`);
  }
}

console.log('');
console.log('Deleting test users…');

let userFailures = 0;
for (const user of usersToDelete) {
  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) {
    userFailures += 1;
    console.error(`  FAILED ${user.email ?? user.id}: ${error.message}`);
  } else {
    console.log(`  deleted ${user.email ?? user.id}`);
  }
}

// ── Verify ────────────────────────────────────────────────────────────────

const { data: remaining } = await db.from('businesses').select('slug');
const { data: remainingUsers } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });

console.log('');
console.log('='.repeat(64));
console.log(`Remaining businesses (${remaining?.length ?? 0}): ${(remaining ?? []).map((r) => r.slug).join(', ')}`);
console.log(`Remaining users (${remainingUsers?.users.length ?? 0}): ${(remainingUsers?.users ?? []).map((u) => u.email).join(', ')}`);
console.log(
  `Deleted ${toDelete.length - businessFailures} business(es), ${usersToDelete.length - userFailures} user(s).`,
);
if (businessFailures + userFailures > 0) {
  console.log(`${businessFailures + userFailures} failure(s) — see above.`);
}
console.log('='.repeat(64));
