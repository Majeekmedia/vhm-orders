/**
 * Minimal .env loader for the maintenance scripts.
 *
 * The scripts run under plain `node`, outside Next.js, so `process.env` is not
 * populated from `.env.local` automatically. Reading the file here keeps the
 * scripts dependency-free.
 *
 * This never prints a value. Only the variable NAMES are reported as missing.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function loadEnv(file = '.env.local') {
  const path = join(process.cwd(), file);
  if (!existsSync(path)) return;

  const contents = readFileSync(path, 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;

    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;

    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();

    // Strip matching surrounding quotes, which is how some values get pasted.
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    // Never overwrite a value already provided by the real environment.
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
