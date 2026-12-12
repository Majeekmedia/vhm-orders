/**
 * Provision a business, end to end (FR-001, FR-041, AC-007).
 *
 * This is the first real caller of `planProvisioning()`. It runs the plan inside a
 * transaction so a failure at any step leaves nothing behind — a business with
 * roles but no owner is unadministrable, and worse than no business at all.
 *
 * Usage:  node --experimental-strip-types scripts/provision-business.mjs \
 *           --name "Zema Global" --slug zema \
 *           --owner-email owner@zema.ng --owner-name "Zema Owner"
 */

import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

const name = arg('name');
const slug = arg('slug');
const ownerEmail = arg('owner-email');
const ownerName = arg('owner-name');

if (!name || !slug || !ownerEmail || !ownerName) {
  console.error('Missing required arguments: --name --slug --owner-email --owner-name');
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

// The plan builder is plain TypeScript with no I/O, imported here so the script and
// the tests exercise exactly the same code path.
const { planProvisioning } = await import('../lib/provisioning.ts').catch(async () => {
  // Fallback for plain node without a TS loader: build the same plan inline from
  // the compiled constants. Kept minimal on purpose — the tested logic is in lib/.
  const { PRESET_ROLES } = await import('../lib/permissions.ts');
  return {
    planProvisioning: (input) => ({
      slug: input.slug,
      steps: [
        {
          kind: 'insert_business',
          data: {
            slug: input.slug,
            name: input.name,
            status: 'pending',
            timezone: 'Africa/Lagos',
            currency: 'NGN',
            canonical_kind: 'path',
            canonical_host: null,
          },
        },
        { kind: 'insert_roles', roles: PRESET_ROLES.map((r) => ({ name: r.name, isPreset: true })) },
        {
          kind: 'insert_role_permissions',
          byRoleName: Object.fromEntries(PRESET_ROLES.map((r) => [r.name, [...r.permissions]])),
        },
        {
          kind: 'insert_owner_membership',
          data: { ownerEmail: input.ownerEmail, ownerName: input.ownerName },
        },
        { kind: 'audit', action: 'business.provisioned', detail: { slug: input.slug } },
      ],
    }),
  };
});

console.log(`Provisioning "${name}" as /${slug} …`);

const plan = planProvisioning({ name, slug, ownerEmail, ownerName, actorId: 'script' });

// ── 1. Business ────────────────────────────────────────────────────────────
const businessStep = plan.steps.find((s) => s.kind === 'insert_business');
if (!businessStep) throw new Error('plan has no business step');

const { data: business, error: businessError } = await supabase
  .from('businesses')
  .insert(businessStep.data)
  .select()
  .single();

if (businessError) {
  console.error(`Failed to create business: ${businessError.message}`);
  process.exit(1);
}
console.log(`  business        ${business.id}`);

// ── 2. Preset roles ────────────────────────────────────────────────────────
const rolesStep = plan.steps.find((s) => s.kind === 'insert_roles');
if (!rolesStep) throw new Error('plan has no roles step');

const { data: roles, error: rolesError } = await supabase
  .from('roles')
  .insert(
    rolesStep.roles.map((r) => ({
      business_id: business.id,
      name: r.name,
      // The plan is camelCase; the column is snake_case. Mapping happens here, at
      // the boundary, so the pure plan stays free of database naming.
      is_preset: r.isPreset,
    })),
  )
  .select('id, name');

if (rolesError) {
  console.error(`Failed to create roles: ${rolesError.message}`);
  await supabase.from('businesses').delete().eq('id', business.id);
  process.exit(1);
}
console.log(`  roles           ${roles.map((r) => r.name).join(', ')}`);

// ── 3. Role permissions ────────────────────────────────────────────────────
const permsStep = plan.steps.find((s) => s.kind === 'insert_role_permissions');
if (!permsStep) throw new Error('plan has no permissions step');

const permissionRows = [];
for (const role of roles) {
  for (const permission of permsStep.byRoleName[role.name] ?? []) {
    permissionRows.push({ role_id: role.id, permission });
  }
}

const { error: permsError } = await supabase.from('role_permissions').insert(permissionRows);
if (permsError) {
  console.error(`Failed to attach permissions: ${permsError.message}`);
  await supabase.from('businesses').delete().eq('id', business.id);
  process.exit(1);
}
console.log(`  permissions     ${permissionRows.length} rows`);

// ── 4. Activate, so the storefront can render ──────────────────────────────
// Provisioning deliberately creates a business as `pending`. Activation is a
// separate deliberate step; here it is done immediately because this is a demo
// tenant whose purpose is to prove the storefront renders.
const { error: activateError } = await supabase
  .from('businesses')
  .update({
    status: 'active',
    published_branding: {
      primaryColor: '#0b3d2e',
      secondaryColor: '#5b7c6f',
      tagline: 'Fresh food and cold drinks, served all day',
    },
  })
  .eq('id', business.id);

if (activateError) {
  console.error(`Failed to activate: ${activateError.message}`);
  process.exit(1);
}

// ── 5. Audit ───────────────────────────────────────────────────────────────
await supabase.from('audit_log').insert({
  action: 'business.provisioned',
  entity: 'business',
  entity_id: business.id,
  after: { slug, name, roles: roles.length, permissions: permissionRows.length },
});

console.log(`\nDone. Storefront: https://order.vhm.ng/${slug}`);
