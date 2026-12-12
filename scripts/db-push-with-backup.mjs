/**
 * Push schema migrations, but only after a verified backup.
 *
 * This exists because "remember to back up first" is a habit, and habits fail at
 * exactly the wrong moment — usually when someone is in a hurry. Making the backup
 * a precondition of the push turns it from a promise into a gate.
 *
 * Order, and every step is deliberate:
 *
 *   1. Back up. **If the backup fails, the push does not happen.** A failed backup
 *      means the safety net is missing, and pushing without one is the exact
 *      scenario that has cost data before.
 *   2. Verify the backup parses (`pg_restore --list`), which the backup script does.
 *   3. Only then run `supabase db push`.
 *
 * Usage:
 *   npm run db:push
 *   npm run db:push -- --label adding-orders-table
 */

import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

const label = arg('label', 'pre-migration');

function run(script, extraArgs = []) {
  return spawnSync(process.execPath, [script, ...extraArgs], {
    encoding: 'utf8',
    stdio: 'inherit',
    windowsHide: true,
  });
}

console.log('─'.repeat(60));
console.log('STEP 1/2  Backup before migrating');
console.log('─'.repeat(60));

const backup = run('scripts/backup-database.mjs', ['--label', label]);

if (backup.status !== 0) {
  console.error('');
  console.error('═'.repeat(60));
  console.error('MIGRATION ABORTED — the backup did not succeed.');
  console.error('═'.repeat(60));
  console.error('Nothing was written to the database.');
  console.error('Fix the backup first, then re-run. Do not bypass this.');
  process.exit(1);
}

console.log('');
console.log('─'.repeat(60));
console.log('STEP 2/2  Applying migrations');
console.log('─'.repeat(60));

const push = spawnSync(
  'supabase',
  ['db', 'push', '--include-all', '--yes'],
  { encoding: 'utf8', stdio: 'inherit', windowsHide: true, shell: true },
);

if (push.status !== 0) {
  console.error('');
  console.error('═'.repeat(60));
  console.error('MIGRATION FAILED — your backup from step 1 is intact.');
  console.error('═'.repeat(60));
  console.error('Restore with:');
  console.error('  npm run db:verify-restore   (proves the archive is readable)');
  console.error('  pg_restore --dbname="<target>" --no-owner --no-privileges backups/<file>.dump');
  process.exit(1);
}

console.log('');
console.log('Migration applied. Backup retained in backups/ for rollback.');
