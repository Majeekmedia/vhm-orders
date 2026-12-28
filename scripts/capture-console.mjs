/**
 * Capture the owner console dashboard at the widths the redesign was checked at.
 *
 * Signs in with the LOCAL test owner from .env.local (no secret is ever typed into a
 * command line or a chat) and writes PNGs OUTSIDE the repository so no binary lands in
 * git.
 *
 * Usage:  node scripts/capture-console.mjs [baseUrl] [outputDir]
 */

import { config as loadEnv } from 'dotenv';
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

loadEnv({ path: '.env.local', quiet: true });

const BASE = process.argv[2] ?? 'http://localhost:3000';
const OUT =
  process.argv[3] ?? 'C:\\Users\\HP\\Desktop\\Dev_workspace\\_extract\\console-redesign-shots';
const EMAIL = process.env.CONSOLE_TEST_EMAIL ?? '';
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD ?? '';

if (EMAIL === '' || PASSWORD === '') {
  console.error('CONSOLE_TEST_EMAIL / CONSOLE_TEST_PASSWORD missing from .env.local');
  process.exit(1);
}

const WIDTHS = [
  { name: '1440-desktop', width: 1440, height: 900 },
  { name: '1024-laptop', width: 1024, height: 768 },
  { name: '768-tablet', width: 768, height: 1024 },
  { name: '430-phone', width: 430, height: 932 },
  { name: '390-phone', width: 390, height: 844 },
  { name: '360-phone', width: 360, height: 780 },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();

for (const size of WIDTHS) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60_000 }),
    page.press('input[type="password"]', 'Enter'),
  ]);

  await page.goto(`${BASE}/console`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  // Above the fold (what a user sees first) and the whole page.
  await page.screenshot({ path: join(OUT, `console-${size.name}.png`) });
  await page.screenshot({ path: join(OUT, `console-${size.name}-full.png`), fullPage: true });

  // On a phone, also capture the drawer (where Security and Sign out live).
  if (size.width < 1024) {
    const menu = page.locator('.vhc-drawer-btn');
    if ((await menu.count()) > 0) {
      await menu.click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(OUT, `console-${size.name}-drawer.png`) });
    }
  }

  console.log('captured', size.name);
  await context.close();
}

await browser.close();
console.log('shots in', OUT);
