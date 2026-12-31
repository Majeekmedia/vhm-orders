/**
 * Verify the staff surfaces in a real browser: the order board, take-an-order and tasks.
 *
 * What this proves and why it is a browser check rather than a unit test:
 *   - the staff screens render (a CSS mistake in console.css would blank them silently);
 *   - every staff control clears the 44px touch minimum a waiter needs one-handed;
 *   - no horizontal overflow at phone and desktop widths;
 *   - no console errors, and the guide says the pages still answer 200.
 *
 * Usage:  node scripts/probe-staff.mjs [baseUrl]
 */

import { config as loadEnv } from 'dotenv';
import { chromium } from '@playwright/test';

loadEnv({ path: '.env.local', quiet: true });

const BASE = process.argv[2] ?? 'http://localhost:3000';
const EMAIL = process.env.CONSOLE_TEST_EMAIL ?? '';
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD ?? '';
const OUT = 'C:\\Users\\HP\\Desktop\\Dev_workspace\\_extract\\console-redesign-shots';

if (EMAIL === '' || PASSWORD === '') {
  console.error('CONSOLE_TEST_EMAIL / CONSOLE_TEST_PASSWORD missing from .env.local');
  process.exit(1);
}

const browser = await chromium.launch();

async function signIn(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60_000 }),
    page.press('input[type="password"]', 'Enter'),
  ]);
  return { context, page };
}

const routes = [
  { path: '/console/orders', name: 'board' },
  { path: '/console/tasks', name: 'tasks' },
  { path: '/console/orders/take', name: 'take' },
];

const widths = [
  { name: '390', width: 390, height: 844 },
  { name: '1440', width: 1440, height: 900 },
];

const rows = [];

for (const w of widths) {
  const { context, page } = await signIn(w.width, w.height);
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  for (const route of routes) {
    const response = await page.goto(`${BASE}${route.path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    const data = await page.evaluate(() => {
      const small = [];
      // Every staff button that is visible and enabled should clear 44px in one axis.
      for (const el of document.querySelectorAll('.vhs-btn, .vhs-send, .vhs-tick, .vhs-dish, .vhs-stepper button, .vhs-chip')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.height < 44) small.push({ tag: el.tagName, cls: el.className, h: Math.round(r.height) });
      }
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        h1: document.querySelector('.vhs-head h1')?.textContent?.trim() ?? null,
        cards: document.querySelectorAll('.vhs-card').length,
        stages: document.querySelectorAll('.vhs-stage').length,
        strips: document.querySelectorAll('.vhs-strip').length,
        checklists: document.querySelectorAll('.vhs-checklist').length,
        dishButtons: document.querySelectorAll('.vhs-dish').length,
        ticket: document.querySelectorAll('.vhs-ticket').length,
        tooSmall: small.slice(0, 5),
        tooSmallCount: small.length,
      };
    });

    rows.push({ width: w.name, route: route.name, status: response?.status() ?? 0, ...data });
    await page.screenshot({ path: `${OUT}/staff-${route.name}-${w.name}.png`, fullPage: true });
  }

  rows.push({ width: w.name, consoleErrors: errors.length, firstError: errors[0] ?? null });
  await context.close();
}

for (const r of rows) console.log(JSON.stringify(r));
await browser.close();
