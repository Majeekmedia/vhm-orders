/**
 * Seed a demo business with a venue, tables, a menu and QR codes.
 *
 * ## Why this exists
 *
 * A prototype has to be demonstrable on demand. Clicking through six screens to create a
 * venue, four tables and eight menu items before anything can be shown is not a demo — it
 * is setup. This script creates a complete, orderable state in one command.
 *
 * ## Idempotent by design
 *
 * Re-running does not duplicate anything: it looks for each thing by natural key (venue
 * name, table label, category name, item name) and only creates what is missing. That
 * matters because a demo is usually re-run after something went wrong.
 *
 * ## What it does NOT do
 *
 * It does not activate the tables. Activation is a shift operation staff perform, and a
 * seeded demo that starts "open" would hide the fact that closing a table is a real step.
 * Use `--activate` to override when you want a one-command demo.
 *
 * Usage:
 *   node scripts/seed-demo-menu.mjs --slug zema
 *   node scripts/seed-demo-menu.mjs --slug zema --activate --apply
 */

import { loadEnv } from './lib/load-env.mjs';

loadEnv();

const { createClient } = await import('@supabase/supabase-js');
const { randomBytes } = await import('node:crypto');

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const slug = arg('slug', 'zema');
const apply = has('apply');
const activate = has('activate');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const db = createClient(url, serviceKey, { auth: { persistSession: false } });

/** The demo menu. Prices are in naira; converted to kobo below. */
const MENU = [
  {
    category: 'Starters',
    items: [
      { name: 'Peppered Gizzard', price: 3500, description: 'Spicy, tossed in our house sauce' },
      { name: 'Puff Puff (6)', price: 1500, description: 'Freshly fried, served warm' },
      { name: 'Suya Skewers', price: 4000, description: 'Beef skewers with yaji spice', station: 'Kitchen' },
    ],
  },
  {
    category: 'Mains',
    items: [
      { name: 'Jollof Rice', price: 5000, description: 'Smoky party jollof with fried plantain' },
      { name: 'Fried Rice', price: 5200, description: 'With chicken and mixed vegetables' },
      { name: 'Grilled Chicken', price: 7500, description: 'Half chicken, chargrilled' },
      { name: 'Egusi Soup & Pounded Yam', price: 6000, description: 'Rich melon soup with assorted meat' },
    ],
  },
  {
    category: 'Drinks',
    items: [
      { name: 'Chapman', price: 2500, description: 'House blend, served over ice', station: 'Bar' },
      { name: 'Bottled Water', price: 800, description: '75cl', station: 'Bar' },
      { name: 'Star Lager', price: 1800, description: '60cl', station: 'Bar' },
      { name: 'Zobo', price: 1500, description: 'Chilled hibiscus drink', station: 'Bar' },
    ],
  },
];

const nairaToKobo = (naira) => Math.round(naira * 100);
const generateToken = () => randomBytes(16).toString('hex');

console.log('');
console.log('='.repeat(64));
console.log(apply ? 'SEED DEMO MENU — APPLY' : 'SEED DEMO MENU — DRY RUN');
console.log('='.repeat(64));

// ── Business ──────────────────────────────────────────────────────────────

const { data: business, error: businessError } = await db
  .from('businesses')
  .select('id, slug, name, status')
  .eq('slug', slug)
  .maybeSingle();

if (businessError || !business) {
  console.error(`No business with slug "${slug}".`);
  process.exit(1);
}
console.log(`Business : ${business.name} (/${business.slug}) · ${business.status}`);

// ── Stations ──────────────────────────────────────────────────────────────
// Needed so items can be routed; the RPC is idempotent.

await db.rpc('seed_default_stations', { target_business: business.id });

const { data: stationRows } = await db
  .from('stations')
  .select('id, name')
  .eq('business_id', business.id);
const stationByName = new Map((stationRows ?? []).map((row) => [row.name, row.id]));
console.log(`Stations : ${(stationRows ?? []).map((row) => row.name).join(', ') || 'none'}`);

// ── Venue ─────────────────────────────────────────────────────────────────

const venueName = 'Main Restaurant';

const { data: existingVenue } = await db
  .from('venues')
  .select('id, name')
  .eq('business_id', business.id)
  .eq('name', venueName)
  .maybeSingle();

let venueId = existingVenue?.id ?? null;
console.log(`Venue    : ${venueName} ${venueId ? '(exists)' : '(will create)'}`);

// ── Tables ────────────────────────────────────────────────────────────────

const tables = [1, 2, 3, 4, 5, 6];

const { data: existingPoints } = await db
  .from('service_points')
  .select('id, label, qr_token')
  .eq('business_id', business.id);

const pointByLabel = new Map((existingPoints ?? []).map((row) => [row.label, row]));
const tablesToCreate = tables.filter((number) => !pointByLabel.has(`Table ${number}`));
console.log(`Tables   : ${tables.length} wanted, ${tablesToCreate.length} to create`);

// ── Categories and items ──────────────────────────────────────────────────

const { data: existingCategories } = await db
  .from('menu_categories')
  .select('id, name')
  .eq('business_id', business.id);
const categoryByName = new Map((existingCategories ?? []).map((row) => [row.name, row.id]));

const { data: existingItems } = await db
  .from('menu_items')
  .select('id, name')
  .eq('business_id', business.id);
const itemNames = new Set((existingItems ?? []).map((row) => row.name));

let categoriesToCreate = 0;
let itemsToCreate = 0;
for (const group of MENU) {
  if (!categoryByName.has(group.category)) categoriesToCreate += 1;
  for (const item of group.items) {
    if (!itemNames.has(item.name)) itemsToCreate += 1;
  }
}

console.log(`Categories: ${MENU.length} wanted, ${categoriesToCreate} to create`);
console.log(`Items     : ${MENU.reduce((sum, group) => sum + group.items.length, 0)} wanted, ${itemsToCreate} to create`);

if (!apply) {
  console.log('');
  console.log('DRY RUN — nothing was written. Re-run with --apply.');
  process.exit(0);
}

// ── Apply ─────────────────────────────────────────────────────────────────

if (venueId === null) {
  const { data, error } = await db
    .from('venues')
    .insert({ business_id: business.id, name: venueName, kind: 'restaurant' })
    .select('id')
    .single();
  if (error) {
    console.error('Could not create the venue:', error.message);
    process.exit(1);
  }
  venueId = data.id;
  console.log(`  created venue : ${venueId}`);
}

for (const number of tables) {
  const label = `Table ${number}`;
  if (pointByLabel.has(label)) continue;

  const { error } = await db.from('service_points').insert({
    business_id: business.id,
    venue_id: venueId,
    label,
    kind: 'table',
    capacity: 4,
    // Inactive unless explicitly asked: activation is a shift action (FR-016).
    status: activate ? 'active' : 'inactive',
    qr_token: generateToken(),
  });

  if (error) console.error(`  table ${number} failed: ${error.message}`);
  else console.log(`  created ${label}${activate ? ' (open)' : ''}`);
}

let sortOrder = 0;
for (const group of MENU) {
  let categoryId = categoryByName.get(group.category) ?? null;

  if (categoryId === null) {
    const { data, error } = await db
      .from('menu_categories')
      .insert({
        business_id: business.id,
        name: group.category,
        sort_order: sortOrder,
        status: 'active',
      })
      .select('id')
      .single();

    if (error) {
      console.error(`  category ${group.category} failed: ${error.message}`);
      sortOrder += 1;
      continue;
    }
    categoryId = data.id;
    console.log(`  created category : ${group.category}`);
  }
  sortOrder += 1;

  let itemOrder = 0;
  for (const item of group.items) {
    if (itemNames.has(item.name)) {
      itemOrder += 1;
      continue;
    }

    const { error } = await db.from('menu_items').insert({
      business_id: business.id,
      category_id: categoryId,
      name: item.name,
      description: item.description ?? '',
      base_price_kobo: nairaToKobo(item.price),
      station_id: item.station ? stationByName.get(item.station) ?? null : null,
      status: 'active',
      sort_order: itemOrder,
    });

    if (error) console.error(`  item ${item.name} failed: ${error.message}`);
    else console.log(`  created item : ${item.name} — ₦${item.price.toLocaleString()}`);

    itemOrder += 1;
  }
}

// ── Report ────────────────────────────────────────────────────────────────

const { data: finalPoints } = await db
  .from('service_points')
  .select('label, status, qr_token')
  .eq('business_id', business.id)
  .order('label');

console.log('');
console.log('--- QR links ---');
for (const point of finalPoints ?? []) {
  console.log(`  ${point.label.padEnd(10)} [${point.status}]  /${business.slug}/t/${point.qr_token}`);
}
console.log('='.repeat(64));
