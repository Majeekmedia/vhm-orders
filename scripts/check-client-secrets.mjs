/**
 * Build-time guard: a server-only secret must never reach the browser bundle.
 *
 * This exists because `NEXT_PUBLIC_` is a naming convention, not a mechanism. If
 * anybody ever exports a secret from a module that a client component imports —
 * directly or three files deep — Next.js inlines the value into the JavaScript it
 * sends to every visitor. The result is a service-role key that bypasses all
 * row-level security, published to the open internet.
 *
 * That is exactly the class of mistake that cannot be caught by review, because
 * the diff that causes it looks completely ordinary.
 *
 * Run after `next build`. Exits non-zero so a deploy fails rather than shipping
 * the leak.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BUILD_DIR = '.next';
const MIN_SECRET_LENGTH = 20;

/** Variables that must never appear in client-side output. */
const SERVER_ONLY_KEYS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'PAYSTACK_SECRET_KEY',
  'PAYSTACK_WEBHOOK_SECRET',
  'CRON_SECRET',
  'VAPID_PRIVATE_KEY',
];

/** Files under .next that are served to browsers. */
function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

/** Only these are shipped to the client; `.next/server` is never public. */
function isClientArtifact(filePath) {
  const normalised = filePath.split('\\').join('/');
  return (
    normalised.includes('/static/') ||
    normalised.includes('/server/app/') && normalised.endsWith('.js')
  ) && !normalised.includes('/cache/');
}

function main() {
  const secrets = [];

  for (const key of SERVER_ONLY_KEYS) {
    const value = process.env[key];
    // Only real values can leak. An absent variable is not a finding.
    if (typeof value === 'string' && value.trim().length >= MIN_SECRET_LENGTH) {
      secrets.push({ key, value: value.trim() });
    }
  }

  if (secrets.length === 0) {
    console.log('[check-client-secrets] no server-only secrets present in this build environment');
    return 0;
  }

  let checked = 0;
  const leaks = [];

  for (const file of walk(BUILD_DIR)) {
    if (!isClientArtifact(file)) continue;
    checked += 1;

    let contents;
    try {
      if (statSync(file).size > 8 * 1024 * 1024) continue; // skip huge sources maps
      contents = readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    for (const { key, value } of secrets) {
      if (contents.includes(value)) {
        leaks.push({ key, file });
      }
    }
  }

  if (leaks.length > 0) {
    console.error('\n[check-client-secrets] FAILED — a server-only secret reached the browser bundle:');
    for (const { key, file } of leaks) {
      // Name the variable and the file, never print the value.
      console.error(`  ${key} found in ${file}`);
    }
    console.error(
      '\nFind the module that exports it and remove it from the client import graph.\n' +
        'Do not "fix" this by renaming the variable.\n',
    );
    return 1;
  }

  console.log(
    `[check-client-secrets] ok — scanned ${checked} client artifact(s), no server-only secret present`,
  );
  return 0;
}

process.exit(main());
