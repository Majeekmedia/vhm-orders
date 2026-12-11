import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'vitest/config';

loadEnv({ path: '.env.local', quiet: true });

/**
 * Configuration for tests that talk to the real Supabase database.
 *
 * Kept separate from `vitest.config.mts` on purpose: the default `npm test` must
 * stay fast, offline and dependency-free, so a developer without credentials is
 * never blocked. These run only under `npm run test:db`.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    include: ['tests/db/**/*.test.ts'],
    environment: 'node',
    // Sequential: these tests share one database and clean up after themselves.
    // Running them in parallel would create race conditions in the uniqueness checks.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
