import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Default suite: pure unit tests only. Fast, offline, no credentials required.
 *
 * Database tests live in `vitest.db.config.mts` and run under `npm run test:db`,
 * so a developer without Supabase access is never blocked by `npm test`.
 */
export default defineConfig({
  resolve: {
    alias: {
      // Mirrors the `@/*` path in tsconfig.json so tests import modules the same
      // way application code does, instead of needing relative paths.
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    include: ['lib/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
