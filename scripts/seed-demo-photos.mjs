/**
 * Give the demo tenant real photography and a cover gallery.
 *
 * WHY
 *
 * The customer menu is judged on how it looks in the first two seconds, and it had no
 * images at all: every dish rendered a monogram tile and the hero had nothing to show.
 * You cannot evaluate a restaurant design without photographs in it.
 *
 * These are Unsplash CDN URLs - free to use, no attribution required for the licence we
 * are using, and hot-linkable. For a real client the photos come from the owner through
 * the branding editor; this script exists only to make the DEMO look like a restaurant.
 *
 * SAFETY
 *
 *   - Dry run by default. Nothing is written without --apply.
 *   - Only touches the tenant with slug 'zema'. Refuses to run against any other slug.
 *   - Only sets image_url / cover_image_url / cover_image_urls. It never deletes a row,
 *     never changes a price and never touches an order.
 *   - Idempotent: running it twice sets the same values.
 *
 * USAGE
 *
 *   node scripts/seed-demo-photos.mjs           # show what would change
 *   node scripts/seed-demo-photos.mjs --apply   # write it
 */

import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { requireBackup } from './lib/backup-gate.mjs';

const APPLY = process.argv.includes('--apply');
const SLUG = 'zema';

const env = readFileSync('.env.local', 'utf8');
const readVar = (name) => {
  const match = env.match(new RegExp(`^${name}=(.*)$`, 'm'));
  return match ? match[1].trim() : null;
};

const url = readVar('NEXT_PUBLIC_SUPABASE_URL');
const serviceKey = readVar('SUPABASE_SERVICE_ROLE_KEY');

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

/*
 * Unsplash photo ids chosen for a modern Nigerian restaurant: jollof, grilled meat,
 * a plated main, a cocktail, and a warm interior for the hero. `w=1200&q=70&auto=format`
 * keeps each file under ~120 KB, which matters on a phone at a table (NFR-001).
 */
const photo = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1200&q=70`;

/** Hero gallery: the cover, then two more slides. */
const HERO = [
  photo('1517248135467-4c7edcad34c4'), // warm restaurant interior
  photo('1414235077428-338989a2e8c0'), // plated fine-dining dish
  photo('1552566626-52f8b828add9'), // dining room, evening
];

/**
 * Dish photography, matched to the seeded menu by name.
 *
 * Anything not listed keeps its monogram tile, which is a deliberate design state, not a
 * gap - a menu with one missing photo should still look intentional.
 */
const BY_NAME = {
  // 1604329023723 was a 404 - verified all ids with a HEAD request before use.
  'Jollof Rice': photo('1596797038530-2c107229654b'),
  'Fried Rice': photo('1512058564366-18510be2db19'),
  'Grilled Chicken': photo('1532550907401-a500c9a57435'),
  'Egusi Soup & Pounded Yam': photo('1546833999-b9f581a1996d'),
  'Peppered Gizzard': photo('1432139555190-58524dae6a55'),
  'Suya Skewers': photo('1529193591184-b1d58069ecdd'),
  'Puff Puff (6)': photo('1601050690597-df0568f70950'),
  Chapman: photo('1536935338788-846bb9981813'),
  'Star Lager': photo('1608270586620-248524c67de9'),
  Zobo: photo('1544145945-f90425340c7e'),
  'Bottled Water': photo('1523362628745-0c100150b504'),
};

async function main() {
  const { data: business, error } = await supabase
    .from('businesses')
    .select('id, slug, name')
    .eq('slug', SLUG)
    .maybeSingle();

  if (error) {
    console.error('Lookup failed:', error.message);
    process.exit(1);
  }
  if (!business) {
    console.error(`No business with slug "${SLUG}". Nothing to do.`);
    process.exit(1);
  }

  // A guard, not a formality: this script must never touch a real client's tenant.
  if (business.slug !== SLUG) {
    console.error('Refusing to run: slug mismatch.');
    process.exit(1);
  }

  console.log(`Business: ${business.name} (${business.slug})`);

  const { data: items } = await supabase
    .from('menu_items')
    .select('id, name, image_url')
    .eq('business_id', business.id)
    .order('name');

  const planned = (items ?? [])
    .filter((item) => BY_NAME[item.name] !== undefined)
    .map((item) => ({ id: item.id, name: item.name, image_url: BY_NAME[item.name] }));

  console.log(`\nHero gallery (${HERO.length} slides):`);
  for (const heroUrl of HERO) console.log(`  ${heroUrl}`);

  console.log(`\nDish photos (${planned.length} of ${(items ?? []).length}):`);
  for (const row of planned) console.log(`  ${row.name}`);

  const withoutPhoto = (items ?? []).filter((item) => BY_NAME[item.name] === undefined);
  if (withoutPhoto.length > 0) {
    console.log(`\nLeft on the monogram tile (${withoutPhoto.length}):`);
    for (const item of withoutPhoto) console.log(`  ${item.name}`);
  }

  if (!APPLY) {
    console.log('\nDry run. Re-run with --apply to write these values.');
    return;
  }

  requireBackup('before-seed-demo-photos');

  const { error: businessError } = await supabase
    .from('businesses')
    .update({
      cover_image_url: HERO[0],
      cover_image_urls: HERO.slice(1),
    })
    .eq('id', business.id);

  if (businessError) {
    console.error('Hero update failed:', businessError.message);
    process.exit(1);
  }
  console.log('\nHero gallery written.');

  let written = 0;
  for (const row of planned) {
    const { error: itemError } = await supabase
      .from('menu_items')
      .update({ image_url: row.image_url })
      .eq('id', row.id)
      .eq('business_id', business.id);

    if (itemError) {
      console.error(`  ${row.name}: ${itemError.message}`);
      continue;
    }
    written += 1;
  }

  console.log(`Dish photos written: ${written}/${planned.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
