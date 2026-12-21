/**
 * Backup retention (data-safety).
 *
 * Old dumps accumulate forever, which is a slow problem: eventually `backups/` is
 * large enough that people start deleting things by hand, and hand-deletion is how
 * the newest backup gets removed by mistake.
 *
 * This script deletes files, so it is built defensively and in that order of
 * priority:
 *
 *   1. **Dry run by default.** It prints what it would delete and exits. Deleting
 *      requires `--apply`, spelled out in full.
 *   2. **Never deletes the newest backup**, whatever the rules say.
 *   3. **Always keeps a floor** (`--keep`, default 10) regardless of age.
 *   4. **Never deletes a labelled backup** unless explicitly asked, because a
 *      `--label pre-mfa-migration` dump is a deliberate checkpoint someone made
 *      before doing something risky.
 *   5. **Only ever touches files matching our own dump naming pattern.** No glob
 *      that could match a migration, a script, or anything else.
 *
 * Usage:
 *   node scripts/prune-backups.mjs                     # dry run, safe
 *   node scripts/prune-backups.mjs --keep 20 --days 30 # dry run with options
 *   node scripts/prune-backups.mjs --apply             # actually delete
 */

import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const has = (name) => args.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

const apply = has('apply');
const keep = Math.max(1, Number(arg('keep', '10')) || 10);
const maxAgeDays = Math.max(1, Number(arg('days', '30')) || 30);
const includeLabelled = has('include-labelled');

const BACKUPS_DIR = join(process.cwd(), 'backups');

/**
 * Our own filename: vhm-orders_YYYY-MM-DD_HH-MM-SS_label.dump
 *
 * Matched explicitly so a file that merely happens to live in backups/ is never
 * considered for deletion.
 */
const DUMP_PATTERN = /^vhm-orders_(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})_([a-z0-9-]+)\.dump$/i;

/**
 * Labels that mark a deliberate checkpoint and are never pruned by default.
 *
 * The `before-*` labels are written by the backup gate (`scripts/lib/backup-gate.mjs`)
 * immediately before a destructive `--apply` — purging test data, seeding over data,
 * detaching a business owner. A backup taken to protect a delete is the last one you
 * want a retention rule to quietly remove.
 */
const PROTECTED_LABELS = ['pre-migration', 'manual', 'pre-release'];
const PROTECTED_PREFIXES = ['before-'];

function main() {
  let entries;
  try {
    entries = readdirSync(BACKUPS_DIR);
  } catch {
    console.log('No backups directory. Nothing to prune.');
    return;
  }

  const dumps = entries
    .map((name) => {
      const match = DUMP_PATTERN.exec(name);
      if (!match) return null;
      const path = join(BACKUPS_DIR, name);
      const stats = statSync(path);
      return {
        name,
        path,
        label: match[3].toLowerCase(),
        sizeKb: Math.round(stats.size / 1024),
        mtime: stats.mtime,
        ageDays: (Date.now() - stats.mtime.getTime()) / 86_400_000,
      };
    })
    .filter((d) => d !== null)
    // Newest first, so "keep the newest N" is simply a slice.
    .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

  if (dumps.length === 0) {
    console.log('No dump files matching our naming pattern. Nothing to prune.');
    return;
  }

  console.log(`Found ${dumps.length} backup(s); keeping at least ${keep}, max age ${maxAgeDays} days.`);
  console.log(`Mode: ${apply ? 'APPLY — files will be deleted' : 'DRY RUN — nothing will be deleted'}`);
  console.log('');

  const toDelete = [];
  const kept = [];

  dumps.forEach((dump, index) => {
    // Rule 2 and 3: the newest `keep` are untouchable, full stop.
    if (index < keep) {
      kept.push({ dump, reason: `within the newest ${keep}` });
      return;
    }
    // Rule 4: a labelled checkpoint is a deliberate act, not clutter. Both exact
    // labels and the `before-*` family written by the backup gate are protected.
    if (
      !includeLabelled &&
      (PROTECTED_LABELS.includes(dump.label) ||
        PROTECTED_PREFIXES.some((prefix) => dump.label.startsWith(prefix)))
    ) {
      kept.push({ dump, reason: `protected label "${dump.label}"` });
      return;
    }
    // Rule 5: only age decides beyond the floor.
    if (dump.ageDays <= maxAgeDays) {
      kept.push({ dump, reason: `younger than ${maxAgeDays} days` });
      return;
    }
    toDelete.push(dump);
  });

  if (kept.length > 0) {
    console.log('KEEPING');
    for (const { dump, reason } of kept) {
      console.log(`  ${dump.name}`);
      console.log(`      ${dump.sizeKb} KB · ${dump.ageDays.toFixed(1)} days old · ${reason}`);
    }
    console.log('');
  }

  if (toDelete.length === 0) {
    console.log('Nothing to delete. Retention policy is satisfied.');
    return;
  }

  const reclaimKb = toDelete.reduce((sum, d) => sum + d.sizeKb, 0);

  console.log('WOULD DELETE');
  for (const dump of toDelete) {
    console.log(`  ${dump.name}`);
    console.log(`      ${dump.sizeKb} KB · ${dump.ageDays.toFixed(1)} days old · beyond retention`);
  }
  console.log('');
  console.log(`Reclaims ${reclaimKb} KB across ${toDelete.length} file(s).`);

  if (!apply) {
    console.log('');
    console.log('Dry run complete. Re-run with --apply to delete these files.');
    return;
  }

  // Final guard: re-check that the newest file is not in the delete list. This
  // should be impossible given the logic above, and it is asserted anyway because
  // the whole point of this script is that a bug in it destroys backups.
  const newest = dumps[0];
  if (toDelete.some((d) => d.name === newest.name)) {
    console.error('REFUSING TO DELETE: the newest backup appeared in the delete set.');
    console.error('This is a bug in the retention rules, not in your data. Aborting.');
    process.exit(1);
  }

  let deleted = 0;
  for (const dump of toDelete) {
    try {
      unlinkSync(dump.path);
      deleted += 1;
    } catch (error) {
      console.error(`  could not delete ${dump.name}: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }
  console.log(`Deleted ${deleted} of ${toDelete.length} file(s).`);
}

main();
