/**
 * Create a platform super admin (FR-060).
 *
 * There is deliberately **no** in-app way to become a platform admin, and no
 * "first user wins" bootstrap. Both are privilege-escalation bugs. Creating the
 * first admin requires shell access to this machine and the service-role key, which
 * is the correct level of friction for the highest-privilege role in the platform.
 *
 * Usage:
 *   node scripts/create-platform-admin.mjs --email you@vhm.ng --name "Your Name"
 *
 * If the auth user does not exist, it is created with a random password and the
 * script prints a one-time reset link. It never prints the service-role key.
 */

import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

const email = arg('email').trim().toLowerCase();
const name = arg('name').trim();

if (!email || !name) {
  console.error('Usage: node scripts/create-platform-admin.mjs --email <email> --name "<name>"');
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

console.log(`Looking up ${email} …`);

// Find the auth user, creating one if absent. `listUsers` pages; for a bootstrap
// script a single page is enough, and the create path handles the rest.
const { data: list, error: listError } = await supabase.auth.admin.listUsers({
  page: 1,
  perPage: 200,
});

if (listError) {
  console.error(`Could not list users: ${listError.message}`);
  process.exit(1);
}

let user = list.users.find((u) => (u.email ?? '').toLowerCase() === email);

if (!user) {
  console.log('  no auth user; creating one with a random password');
  // A random, unguessable password. The admin must use the reset link, so the
  // script never transmits a usable credential.
  const randomPassword = crypto.randomUUID() + crypto.randomUUID();

  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email,
    password: randomPassword,
    email_confirm: true,
  });

  if (createError || !created.user) {
    console.error(`Could not create user: ${createError?.message ?? 'unknown'}`);
    process.exit(1);
  }
  user = created.user;
  console.log(`  auth user        ${user.id}`);
} else {
  console.log(`  auth user        ${user.id} (existing)`);
}

// Grant the platform admin role. `upsert` makes the script safe to re-run.
const { error: grantError } = await supabase
  .from('platform_admins')
  .upsert({ user_id: user.id, name }, { onConflict: 'user_id' });

if (grantError) {
  console.error(`Could not grant platform admin: ${grantError.message}`);
  process.exit(1);
}
console.log('  platform_admin   granted');

// Issue a single-use recovery link so the admin can set their own password.
const { data: link, error: linkError } = await supabase.auth.admin.generateLink({
  type: 'recovery',
  email,
});

if (linkError) {
  console.warn(`  warning: could not generate a recovery link (${linkError.message})`);
  console.warn('  use Supabase dashboard → Authentication → Send password recovery');
} else {
  console.log('\nOne-time sign-in link (valid briefly, single use):');
  console.log(`  ${link.properties.action_link}`);
}

// Audit the grant. A platform admin appearing without a record is exactly the
// event an audit log exists to capture.
await supabase.from('audit_log').insert({
  action: 'platform_admin.granted',
  entity: 'platform_admins',
  entity_id: user.id,
  after: { email, name },
});

console.log('\nDone. Sign in at /login');
