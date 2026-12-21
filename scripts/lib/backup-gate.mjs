/**
 * Backup gate — a hard precondition for any script that deletes or overwrites.
 *
 * ## Why this exists
 *
 * "Always back up before deleting" was already a written rule
 * (`steering/permissions.md`), but it lived as a habit: nothing enforced it.
 * `db:push` had a gate (backup, then abort the migration if the backup failed),
 * while the purge scripts would happily run `--apply` with no backup at all.
 *
 * A habit fails at exactly the wrong moment — a hurry. A gate cannot be
 * skipped by being in a hurry, so the rule becomes code.
 *
 * ## What it does
 *
 * Runs `scripts/backup-database.mjs` (which itself verifies the archive parses)
 * and **aborts the caller if the backup does not succeed**. Nothing is deleted or
 * overwritten unless a complete, verified backup exists.
 *
 * Usage:
 *   import { requireBackup } from './lib/backup-gate.mjs';
 *   requireBackup('before-purge-test-orders');
 *
 * The label becomes part of the backup filename, so the file that protects a
 * delete is identifiable afterwards.
 */

import { spawnSync } from 'node:child_process';

/**
 * Turn an arbitrary label into the filename-safe form the backup script expects.
 *
 * @param {string} label
 * @returns {string}
 */
export function backupLabelFor(label) {
  return String(label || 'before-destructive-action').replace(/[^a-z0-9-]/gi, '-');
}

/**
 * Decide whether the caller must abort.
 *
 * A backup run that could not start (status null) counts as a failure: when
 * nothing is known about the backup, the safe answer is "no".
 *
 * @param {number | null} status  Exit status of the backup script.
 * @returns {boolean} true when the caller must abort.
 */
export function backupFailed(status) {
  return status !== 0;
}

/**
 * Run the backup script, or abort the calling process.
 *
 * `spawnSync` is injectable so a unit test can prove the abort behaviour without
 * touching a real database.
 *
 * @param {string} label
 * @param {{ run?: (command: string, args: string[], options: object) => { status: number | null } }} [options]
 * @returns {void} Exits with code 1 when the backup fails.
 */
export function requireBackup(label, options = {}) {
  const safeLabel = backupLabelFor(label);
  const run =
    options.run ?? ((command, args, runOptions) => spawnSync(command, args, runOptions));

  console.log('');
  console.log('BACKUP GATE — a verified backup is required before this action.');
  console.log(`  label : ${safeLabel}`);

  const result = run(process.execPath, ['scripts/backup-database.mjs', '--label', safeLabel], {
    encoding: 'utf8',
    stdio: 'inherit',
    windowsHide: true,
  });

  if (backupFailed(result.status)) {
    console.error('');
    console.error('='.repeat(64));
    console.error('ABORTED — the backup did not succeed. Nothing was deleted or changed.');
    console.error('='.repeat(64));
    console.error('Fix the backup first, then re-run. Do not bypass this gate.');
    process.exit(1);
  }

  console.log('');
  console.log('BACKUP GATE — backup complete and verified. Proceeding.');
}
