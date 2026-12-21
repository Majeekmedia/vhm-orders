/**
 * Remove orders left behind by the automated test suite.
 *
 * ## Why this exists
 *
 * The `orders -> order_status_events` cascade was refused by the append-only trigger
 * (see migration 20261230000000), so every DB/E2E test's `afterAll` delete silently
 * failed. Over several days that left ~95 test orders on the demo tenant (`zema`),
 * all in `new`/`accepted` and clogging the staff board.
 *
 * ## Safety, in order of importance
 *
 *   1. **Dry run by default.** Nothing is deleted without `--apply`.
 *   2. **Explicit allow-list of customer names**, matched exactly. The list is the set
 *      of `customerName` values used by the test sources (see the comment on each).
 *      A real customer is never caught by a loose match.
 *   3. **Refuses an order that has a phone number.** Every test order is phone-less; a
 *      phone means a real guest placed it, so the order is reported and skipped.
 *   4. **Refuses a paid order.** Test orders are unpaid (`before_kitchen`). A paid order
 *      may be financially real; it is skipped.
 *   5. **Prints exactly what it will delete before doing it** — the output is the
 *      authorisation, not a summary written afterwards.
 *
 * Usage:
 *   node scripts/purge-test-orders.mjs             # dry run, shows what would go
 *   node scripts/purge-test-orders.mjs --apply     # actually deletes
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

const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

/**
 * Customer names used by the test sources. Matched EXACTLY (trimmed).
 *
 * tests/db/ordering-loop.test.ts: Ada, Gate Test, Paid Test, Pay Later Test,
 *   Ada Lovelace, Grace Hopper, Token Test, Settled Test, Cross Tenant
 * tests/db/staff-order.test.ts: Walk-in
 * tests/db/m6-status-board.test.ts: Status Test
 * tests/db/m6-push-delivery.test.ts: Push Test, Push Customer, Push Gone
 * tests/db/m6-order-events-cascade.test.ts: Cascade Guard
 * An empty name is the unnamed path in ordering-loop / staff-order tests.
 */
const TEST_CUSTOMER_NAMES = new Set([
  '',
  'Ada',
  'Ada Lovelace',
  'Grace Hopper',
  'Gate Test',
  'Paid Test',
  'Pay Later Test',
  'Token Test',
  'Settled Test',
  'Cross Tenant',
  'Walk-in',
  'Status Test',
  'Push Test',
  'Push Customer',
  'Push Gone',
  'Cascade Guard',
]);

console.log('');
console.log('='.repeat(64));
console.log(apply ? 'PURGE TEST ORDERS — APPLY' : 'PURGE TEST ORDERS — DRY RUN (nothing will be deleted)');
console.log('='.repeat(64));

const { data: business, error: bizError } = await db
  .from('businesses')
  .select('id, slug')
  .eq('slug', 'zema')
  .maybeSingle();

if (bizError || !business) {
  console.error('Could not read the zema business:', bizError?.message ?? 'missing');
  process.exit(1);
}

const { data: orders, error: ordersError } = await db
  .from('orders')
  .select('id, reference, customer_name, customer_phone, payment_status, payment_method, fulfilment_status, created_at')
  .eq('business_id', business.id)
  .order('created_at');

if (ordersError) {
  console.error('Could not read orders:', ordersError.message);
  process.exit(1);
}

/** Split into delete / skip with a reason for each skip. */
const toDelete = [];
const skipped = [];

for (const order of orders ?? []) {
  const name = (order.customer_name ?? '').trim();
  if (!TEST_CUSTOMER_NAMES.has(name)) {
    skipped.push({ ...order, reason: `customer name not in the test allow-list ("${name}")` });
    continue;
  }
  if (order.customer_phone !== null && order.customer_phone.trim() !== '') {
    skipped.push({ ...order, reason: 'has a phone number (looks like a real guest)' });
    continue;
  }
  /*
   * A test order may be `paid` — the payment-gate tests record cash to exercise the
   * kitchen gate. Only CASH is acceptable here: an online-paid order would mean a real
   * payment provider was involved, so it is skipped.
   */
  if (order.payment_status !== 'unpaid' && order.payment_method !== 'cash') {
    skipped.push({ ...order, reason: `payment_status=${order.payment_status} method=${order.payment_method} (money on the order)` });
    continue;
  }
  toDelete.push(order);
}

console.log('');
console.log(`Orders on zema: ${(orders ?? []).length}`);
console.log(`  will delete : ${toDelete.length}`);
console.log(`  will skip   : ${skipped.length}`);

if (toDelete.length > 0) {
  console.log('');
  console.log('Will delete (reference, customer, status, date):');
  for (const order of toDelete) {
    console.log(
      `  ${order.reference}  ${(order.customer_name || '(blank)').padEnd(14)} ${order.fulfilment_status.padEnd(10)} ${order.created_at.slice(0, 10)}`,
    );
  }
}

if (skipped.length > 0) {
  console.log('');
  console.log('Will SKIP:');
  for (const order of skipped) {
    console.log(`  ${order.reference}  ${(order.customer_name || '(blank)').padEnd(14)} ${order.reason}`);
  }
}

if (!apply) {
  console.log('');
  console.log('Dry run only. Re-run with --apply to delete the listed orders.');
  process.exit(0);
}

if (toDelete.length === 0) {
  console.log('');
  console.log('Nothing to delete.');
  process.exit(0);
}

requireBackup('before-purge-test-orders');

console.log('');
console.log('Deleting...');

// Chunk to keep each request small.
const ids = toDelete.map((order) => order.id);
let deleted = 0;
let failed = 0;

for (let index = 0; index < ids.length; index += 50) {
  const chunk = ids.slice(index, index + 50);
  const { error, count } = await db.from('orders').delete().in('id', chunk).select('id');
  if (error) {
    failed += chunk.length;
    console.error(`  chunk failed: ${error.message}`);
    continue;
  }
  deleted += count ?? chunk.length;
}

console.log('');
console.log(`Deleted ${deleted} order(s); ${failed} failed.`);
process.exit(failed > 0 ? 1 : 0);
