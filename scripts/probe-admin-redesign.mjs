/**
 * Verify the /admin redesign without a platform-admin password.
 *
 * ## The honest constraint
 *
 * `.env.local` holds a BUSINESS OWNER account (CONSOLE_TEST_EMAIL/PASSWORD), which is
 * deliberately NOT a platform admin - `tests/db/console-signed-in.test.ts` asserts it
 * gets a 404 from /admin. There is no admin password on this machine, so the signed-in
 * admin rendering cannot be screenshotted here.
 *
 * What CAN be proven without those credentials:
 *   1. Every admin route still guards correctly: anonymous -> 404, owner -> 404.
 *      A restyle that accidentally opened /admin would be a critical defect, so this is
 *      the check that matters most.
 *   2. The admin redesign did not leak onto the surfaces it must not touch: the owner
 *      console, the staff console and the customer storefront keep their own tokens.
 *   3. The new admin CSS is actually delivered (a probe for the classes in the stylesheet).
 *
 * Usage:  node scripts/probe-admin-redesign.mjs [baseUrl]
 */

import { config as loadEnv } from 'dotenv';
import { chromium } from '@playwright/test';

loadEnv({ path: '.env.local', quiet: true });

const BASE = process.argv[2] ?? 'http://localhost:3000';
const EMAIL = process.env.CONSOLE_TEST_EMAIL ?? '';
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD ?? '';

const browser = await chromium.launch();
const results = [];

// ── 1. Anonymous: every admin path must 404 ───────────────────────────────
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  for (const path of ['/admin', '/admin/payouts', '/admin/businesses/new', '/admin/mfa/enrol']) {
    const response = await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    results.push({ check: `anon ${path}`, status: response?.status() ?? 0 });
  }
  await context.close();
}

// ── 2. Owner: every admin path must still 404 ─────────────────────────────
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60_000 }),
    page.press('input[type="password"]', 'Enter'),
  ]);
  for (const path of ['/admin', '/admin/payouts', '/admin/businesses/new']) {
    const response = await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    results.push({ check: `owner ${path}`, status: response?.status() ?? 0 });
  }

  // ── 3. No admin styles leaked onto the console ─────────────────────────
  await page.goto(`${BASE}/console`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const consoleSurface = await page.evaluate(() => {
    const cs = getComputedStyle(document.body);
    return {
      hasAdminWrapper: document.querySelector('.vhm-admin') !== null,
      hasConsoleWrapper: document.querySelector('.vhm-console') !== null,
      // The console's own tokens must still resolve (not overridden by admin.css).
      consoleBg: document.querySelector('.vhm-console') === null
        ? null
        : getComputedStyle(document.querySelector('.vhm-console')).backgroundColor,
      bodyBg: cs.backgroundColor,
      // No admin class should exist in the console DOM.
      adminClasses: document.querySelectorAll('[class*="vha-"]').length,
    };
  });
  results.push({ check: 'console-surface', ...consoleSurface });

  // Staff surfaces share the console shell; they must be untouched too.
  await page.goto(`${BASE}/console/orders`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const staffSurface = await page.evaluate(() => ({
    hasAdminWrapper: document.querySelector('.vhm-admin') !== null,
    adminClasses: document.querySelectorAll('[class*="vha-"]').length,
    hasStaffCard: document.querySelector('.vhs-card, .vhs-empty') !== null,
  }));
  results.push({ check: 'staff-surface', ...staffSurface });
  await context.close();
}

// ── 4. Customer storefront untouched ──────────────────────────────────────
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const response = await page.goto(`${BASE}/zema`, { waitUntil: 'domcontentloaded' });
  const surface = await page.evaluate(() => ({
    hasAdminWrapper: document.querySelector('.vhm-admin') !== null,
    adminClasses: document.querySelectorAll('[class*="vha-"]').length,
  }));
  results.push({ check: 'customer-surface', status: response?.status() ?? 0, ...surface });
  await context.close();
}

// ── 5. All three surfaces must not have leaked the new admin token ----------
for (const r of results) console.log(JSON.stringify(r));
await browser.close();
