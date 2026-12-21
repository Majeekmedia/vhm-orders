/**
 * Add a "Make it a feast" extras group to main dishes.
 *
 * ## What this creates, concretely
 *
 * One modifier group (`Extras`) with quantity-enabled options:
 *
 *   Extra Beef     +₦1,500    up to 3
 *   Extra Chicken  +₦1,200    up to 3
 *   Turkey         +₦2,000    up to 3
 *   Dodo (plantain) +₦500     up to 3
 *   Salad          +₦700      up to 3
 *   Moi Moi        +₦600      up to 3
 *
 * and attaches it to the rice and swallow dishes. Because it is **one shared group**,
 * editing the price of "Extra Beef" updates it on every dish at once (FR-012).
 *
 * ## Why quantity matters here
 *
 * "Two extra beef" is a normal order. A checkbox cannot express it, so `max_quantity`
 * on each option is what the guest actually uses. The group's own `max_select` caps how
 * many *distinct* extras can be combined, which is a different limit.
 *
 * ## Idempotent
 *
 * Re-running finds the group by name and does not duplicate options or attachments.
 *
 * Usage:
 *   node scripts/seed-extras.mjs --slug zema [--apply]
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

const slug = arg('slug', 'zema');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const db = createClient(url, serviceKey, { auth: { persistSession: false } });

/** Naira prices; converted to kobo below. */
const EXTRAS = [
  { name: 'Extra Beef', price: 1500, maxQuantity: 3, sortOrder: 0 },
  { name: 'Extra Chicken', price: 1200, maxQuantity: 3, sortOrder: 1 },
  { name: 'Turkey', price: 2000, maxQuantity: 2, sortOrder: 2 },
  { name: 'Dodo (plantain)', price: 500, maxQuantity: 3, sortOrder: 3 },
  { name: 'Salad', price: 700, maxQuantity: 2, sortOrder: 4 },
  { name: 'Moi Moi', price: 600, maxQuantity: 3, sortOrder: 5 },
];

/** Dishes that take extras. A drink does not. */
const ITEM_NAMES = [
  'Jollof Rice',
  'Fried Rice',
  'Egusi Soup & Pounded Yam',
  'Grilled Chicken',
];

const nairaToKobo = (naira) => Math.round(naira * 100);

console.log('');
console.log('='.repeat(64));
console.log(apply ? 'SEED EXTRAS — APPLY' : 'SEED EXTRAS — DRY RUN');
console.log('='.repeat(64));

const { data: business, error: businessError } = await db
  .from('businesses')
  .select('id, slug, name')
  .eq('slug', slug)
  .maybeSingle();

if (businessError || !business) {
  console.error(`No business with slug "${slug}".`);
  process.exit(1);
}
console.log(`Business : ${business.name}`);

// ── The shared group ──────────────────────────────────────────────────────

const GROUP_NAME = 'Make it a feast';

const { data: existingGroup } = await db
  .from('modifier_groups')
  .select('id, name, min_select, max_select, is_required')
  .eq('business_id', business.id)
  .eq('name', GROUP_NAME)
  .maybeSingle();

console.log(`Group    : ${GROUP_NAME} ${existingGroup ? '(exists)' : '(will create)'}`);

const { data: items } = await db
  .from('menu_items')
  .select('id, name')
  .eq('business_id', business.id)
  .neq('status', 'archived');

const targetItems = (items ?? []).filter((item) => ITEM_NAMES.includes(item.name));
console.log(`Items    : ${targetItems.length} will get the group (${targetItems.map((i) => i.name).join(', ')})`);
console.log(`Extras   : ${EXTRAS.length} options, each with a quantity`);

if (!apply) {
  console.log('');
  console.log('DRY RUN — nothing was written. Re-run with --apply.');
  process.exit(0);
}

requireBackup('before-seed-extras');

// ── Apply ─────────────────────────────────────────────────────────────────

let groupId = existingGroup?.id ?? null;

if (groupId === null) {
  const { data, error } = await db
    .from('modifier_groups')
    .insert({
      business_id: business.id,
      name: GROUP_NAME,
      // Not required: a dish is perfectly orderable on its own. The extras are the
      // upsell, not a gate. Requiring them would block every plain order.
      min_select: 0,
      // Up to four distinct extras; each may still be added several times.
      max_select: 4,
      is_required: false,
      sort_order: 10,
    })
    .select('id')
    .single();

  if (error) {
    console.error('Could not create the group:', error.message);
    process.exit(1);
  }
  groupId = data.id;
  console.log(`  created group : ${groupId}`);
} else {
  console.log('  reusing existing group');
}

const { data: existingOptions } = await db
  .from('modifiers')
  .select('id, name')
  .eq('group_id', groupId);

const existingNames = new Set((existingOptions ?? []).map((option) => option.name));

for (const extra of EXTRAS) {
  if (existingNames.has(extra.name)) {
    // Keep the price in sync so re-running after a price edit is meaningful.
    const existing = (existingOptions ?? []).find((option) => option.name === extra.name);
    const { error } = await db
      .from('modifiers')
      .update({ price_delta_kobo: nairaToKobo(extra.price), max_quantity: extra.maxQuantity })
      .eq('id', existing.id);
    if (error) console.error(`  ${extra.name} update failed: ${error.message}`);
    continue;
  }

  const { error } = await db.from('modifiers').insert({
    group_id: groupId,
    name: extra.name,
    price_delta_kobo: nairaToKobo(extra.price),
    max_quantity: extra.maxQuantity,
    sort_order: extra.sortOrder,
    is_active: true,
  });

  if (error) console.error(`  ${extra.name} failed: ${error.message}`);
  else console.log(`  created ${extra.name.padEnd(18)} +₦${extra.price.toLocaleString()} ×${extra.maxQuantity}`);
}

// ── Attach ────────────────────────────────────────────────────────────────

for (const item of targetItems) {
  const { error } = await db
    .from('item_modifier_groups')
    .insert({ item_id: item.id, group_id: groupId })
    // Already attached is the expected case on a re-run.
    .select('item_id');

  if (error && error.code !== '23505') {
    console.error(`  attach ${item.name} failed: ${error.message}`);
  } else {
    console.log(`  attached to ${item.name}`);
  }
}

console.log('');
console.log('='.repeat(64));
console.log('Done. These extras appear under each dish on the customer menu.');
console.log('='.repeat(64));
