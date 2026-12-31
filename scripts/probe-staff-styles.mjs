/**
 * Measure the computed styles of the staff surfaces, to prove the CSS layer is live.
 *
 * The board has no orders on the dev database, so its stage grid and order cards do not
 * render. That does not prove the CSS is correct - so this measures what IS on screen
 * (the live strip, the empty state, the take-order dishes and ticket) and additionally
 * injects a sample order card into the DOM to read its computed style.
 *
 * Usage:  node scripts/probe-staff-styles.mjs [baseUrl]
 */

import { config as loadEnv } from 'dotenv';
import { chromium } from '@playwright/test';

loadEnv({ path: '.env.local', quiet: true });

const BASE = process.argv[2] ?? 'http://localhost:3000';
const EMAIL = process.env.CONSOLE_TEST_EMAIL ?? '';
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD ?? '';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.fill('input[type="email"]', EMAIL);
await page.fill('input[type="password"]', PASSWORD);
await Promise.all([
  page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60_000 }),
  page.press('input[type="password"]', 'Enter'),
]);

// ── Board ────────────────────────────────────────────────────────────────
await page.goto(`${BASE}/console/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);

const board = await page.evaluate(() => {
  const read = (sel) => {
    const el = document.querySelector(sel);
    if (el === null) return null;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      display: s.display,
      bg: s.backgroundColor,
      color: s.color,
      border: s.borderColor,
      radius: s.borderRadius,
      pad: s.padding,
      minHeight: s.minHeight,
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  };
  return {
    strip: read('.vhs-strip'),
    stripStatus: read('.vhs-strip-status'),
    dot: read('.vhs-dot'),
    takeBtn: read('.vhs-head-actions .vhs-btn'),
    empty: read('.vhs-empty'),
    emptyText: document.querySelector('.vhs-empty')?.textContent?.trim().slice(0, 80) ?? null,
    head: read('.vhs-head'),
    headH1: read('.vhs-head h1'),
  };
});
console.log('BOARD:', JSON.stringify(board, null, 2));

// ── Inject a sample card to read the order-card style the dev data cannot show ──
const card = await page.evaluate(() => {
  const host = document.querySelector('.vhs-empty')?.parentElement;
  if (host === null || host === undefined) return null;
  host.insertAdjacentHTML(
    'beforeend',
    '<article class="vhs-card" data-new="true"><div class="vhs-card-top"><p class="vhs-ref">VHM-DEMO<span class="vhs-badge-new">NEW</span></p><span class="vhs-total">₦4,500.00</span></div><p class="vhs-meta">Table 4 · Main Restaurant</p></article>',
  );
  const el = host.querySelector('.vhs-card');
  if (el === null) return null;
  const s = getComputedStyle(el);
  const badge = el.querySelector('.vhs-badge-new');
  const bs = badge === null ? null : getComputedStyle(badge);
  return {
    cardBg: s.backgroundColor,
    cardBorder: s.borderColor,
    cardBorderWidth: s.borderTopWidth,
    cardRadius: s.borderRadius,
    cardPad: s.padding,
    badgeBg: bs === null ? null : bs.backgroundColor,
    badgeColor: bs === null ? null : bs.color,
    badgeText: badge === null ? null : badge.textContent,
  };
});
console.log('CARD (injected sample):', JSON.stringify(card, null, 2));

// ── Take an order ────────────────────────────────────────────────────────
await page.goto(`${BASE}/console/orders/take`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);

const take = await page.evaluate(() => {
  const read = (sel) => {
    const el = document.querySelector(sel);
    if (el === null) return null;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      bg: s.backgroundColor,
      color: s.color,
      radius: s.borderRadius,
      minHeight: s.minHeight,
      h: Math.round(r.height),
      w: Math.round(r.width),
    };
  };
  return {
    dish: read('.vhs-dish'),
    dishGrid: read('.vhs-dish-grid'),
    ticket: read('.vhs-ticket'),
    ticketHead: read('.vhs-ticket-head'),
    send: read('.vhs-send'),
    dishCount: document.querySelectorAll('.vhs-dish').length,
    catCount: document.querySelectorAll('.vhs-cat').length,
  };
});
console.log('TAKE:', JSON.stringify(take, null, 2));

// ── Tasks ────────────────────────────────────────────────────────────────
await page.goto(`${BASE}/console/tasks`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const tasks = await page.evaluate(() => ({
  head: document.querySelector('.vhs-head h1')?.textContent ?? null,
  sections: document.querySelectorAll('.vhs-section').length,
  checklist: document.querySelectorAll('.vhs-checklist').length,
  taskRows: document.querySelectorAll('.vhs-task-row').length,
  tick: document.querySelectorAll('.vhs-tick').length,
  emptyText: document.querySelector('.vhs-section-sub')?.textContent?.trim() ?? null,
}));
console.log('TASKS:', JSON.stringify(tasks, null, 2));

await context.close();
await browser.close();
