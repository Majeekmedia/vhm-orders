/**
 * Playwright configuration — real-browser end-to-end tests.
 *
 * ## Why the host is `order.vhm.ng`, not `localhost`
 *
 * The app resolves the tenant from the host or the path (`proxy.ts`). `localhost` is a
 * known *marketing* host in `lib/tenant.ts`, so a tenant page is reached as
 * `/zema/...` on the marketing host — the same shape a real visitor uses. The browser
 * is told to resolve `order.vhm.ng` to `127.0.0.1` (Chromium's host-resolver rule), so
 * the URL in the address bar is the real one and the `Host` header is correct.
 *
 * `webServer.url` is polled by Node, not the browser, so it uses `127.0.0.1` directly.
 *
 * ## Why the server is a production build
 *
 * `next start` serves the built output (the same thing that reaches Vercel). A dev
 * server compiles routes on first request, which makes timings (the 5 s poll, the 4 s
 * status poll) unreliable, and its error overlay can intercept clicks.
 */

import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';

// The specs need the Supabase keys and the demo sign-in, which live in .env.local.
loadEnv({ path: '.env.local', quiet: true });

const PORT = 3399;
const HOST = process.env.PLATFORM_BASE_DOMAIN ?? 'order.vhm.ng';
const BASE_URL = `http://${HOST}:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // One journey at a time: the tests share one database and the canonical demo tenant.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: BASE_URL,
    // Evidence for every failure, kept for a developer to inspect afterwards.
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    launchOptions: {
      args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // Build then serve: the built output is what runs in production, and it keeps the
    // polling timings honest.
    command: `npm run build:only && npm run start -- -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      ...(process.env as Record<string, string>),
      PLATFORM_BASE_DOMAIN: HOST,
    },
  },
});
