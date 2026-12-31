/**
 * Re-run the owner-console evidence checks against the CURRENT build.
 *
 * The evidence file must cite measurements taken now, not remembered from the day the
 * redesign landed. This prints one JSON line per check so the numbers in
 * .aidev/evidence/M5.5-owner-console-redesign-verification.md can be copied from a
 * real run and nothing else.
 *
 * Usage:  node scripts/evidence-console.mjs [baseUrl]
 */

import { config as loadEnv } from 'dotenv';
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

loadEnv({ path: '.env.local', quiet: true });

const BASE = process.argv[2] ?? 'http://localhost:3000';
const EMAIL = process.env.CONSOLE_TEST_EMAIL ?? '';
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD ?? '';
const SHOTS = 'C:\\Users\\HP\\Desktop\\Dev_workspace\\_extract\\console-redesign-shots';

if (EMAIL === '' || PASSWORD === '') {
  console.error('CONSOLE_TEST_EMAIL / CONSOLE_TEST_PASSWORD missing from .env.local');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];

async function signIn(width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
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
  await page.waitForTimeout(700);
  return { context, page };
}

// 1. Every width: no horizontal overflow, no console errors, correct shell.
const widths = [
  { name: '360', width: 360, height: 780 },
  { name: '390', width: 390, height: 844 },
  { name: '430', width: 430, height: 932 },
  { name: '768', width: 768, height: 1024 },
  { name: '1024', width: 1024, height: 768 },
  { name: '1440', width: 1440, height: 900 },
];

for (const size of widths) {
  const { context, page } = await signIn(size.width, size.height);
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const data = await page.evaluate(() => {
    const vis = (sel) => {
      const el = document.querySelector(sel);
      return el !== null && getComputedStyle(el).display !== 'none';
    };
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      sidebar: vis('.vhc-sidebar'),
      bottomNav: vis('.vhc-bottomnav'),
      stats: document.querySelectorAll('.vhc-stat').length,
      cards: document.querySelectorAll('.vhc-card').length,
      tabs: document.querySelectorAll('.vhc-tab').length,
      h1: document.querySelector('.vhc-welcome h1')?.textContent?.trim() ?? null,
    };
  });

  results.push({
    check: `width-${size.name}`,
    overflow: data.scrollWidth > data.innerWidth,
    scrollWidth: data.scrollWidth,
    innerWidth: data.innerWidth,
    sidebar: data.sidebar,
    bottomNav: data.bottomNav,
    stats: data.stats,
    cards: data.cards,
    tabs: data.tabs,
    consoleErrors: errors.length,
    h1: data.h1,
  });

  await page.screenshot({ path: `${SHOTS}/console-${size.name}.png` });
  await page.screenshot({ path: `${SHOTS}/console-${size.name}-full.png`, fullPage: true });

  if (size.width < 1024) {
    await page.locator('.vhc-drawer-btn').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${SHOTS}/console-${size.name}-drawer.png` });
  }

  await context.close();
}

// 2. Desktop: sign-out in the sidebar + top bar, active state, keyboard ring.
{
  const { context, page } = await signIn(1440, 900);
  const signOut = await page.evaluate(() => {
    const foot = document.querySelector('.vhc-side-footer form[action="/logout"] button');
    const top = document.querySelector('.vhc-topbar form[action="/logout"] button');
    const rect = foot?.getBoundingClientRect();
    return {
      sidebarSignOut: foot !== null,
      topbarSignOut: top !== null,
      inViewport: rect ? rect.bottom <= window.innerHeight : false,
      label: foot?.textContent?.trim() ?? null,
    };
  });
  results.push({ check: 'desktop-signout', ...signOut });

  await page.goto(`${BASE}/console/menu`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  const active = await page.evaluate(() => {
    const el = document.querySelector('.vhc-side-link[aria-current="page"]');
    return el === null
      ? null
      : { text: el.textContent.trim(), background: getComputedStyle(el).backgroundColor };
  });
  results.push({ check: 'sidebar-active-on-menu', ...active });

  await page.goto(`${BASE}/console`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => {
    const el = document.activeElement;
    if (el === null) return null;
    return { text: el.textContent?.trim(), boxShadow: getComputedStyle(el).boxShadow };
  });
  results.push({ check: 'focus-ring-first-tab', ...ring });

  await context.close();
}

// 3. Phone: drawer contents (Security + Sign out) and tab heights.
{
  const { context, page } = await signIn(360, 780);
  const tabs = await page.evaluate(() =>
    [...document.querySelectorAll('.vhc-tab')].map((el) => ({
      label: el.textContent.trim(),
      h: Math.round(el.getBoundingClientRect().height),
    })),
  );
  results.push({ check: 'phone-tabs', tabs });

  await page.locator('.vhc-drawer-btn').click();
  await page.waitForTimeout(250);
  const drawer = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    if (d === null) return null;
    const btn = d.querySelector('form[action="/logout"] button[type="submit"]');
    return {
      label: d.getAttribute('aria-label'),
      links: d.querySelectorAll('a[href]').length,
      hasSecurity: d.textContent.includes('Security'),
      hasSignOut: btn !== null,
      signOutHeight: btn ? Math.round(btn.getBoundingClientRect().height) : 0,
      bodyLocked: document.body.style.overflow === 'hidden',
    };
  });
  results.push({ check: 'phone-drawer', ...drawer });

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  results.push({
    check: 'drawer-escape-closes',
    closed: (await page.locator('[role="dialog"]').count()) === 0,
  });

  await context.close();
}

// 4. Admin + customer surfaces unaffected.
{
  const { context, page } = await signIn(1440, 900);
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  const admin = await page.evaluate(() => ({
    hasConsoleWrapper: document.querySelector('.vhm-console') !== null,
    rootPrimary: getComputedStyle(document.body).getPropertyValue('--color-primary').trim(),
  }));
  results.push({ check: 'admin-untouched', ...admin });

  await page.goto(`${BASE}/zema`, { waitUntil: 'domcontentloaded' });
  const store = await page.evaluate(() => ({
    hasConsoleWrapper: document.querySelector('.vhm-console') !== null,
  }));
  results.push({ check: 'customer-untouched', ...store });
  await context.close();
}

for (const r of results) console.log(JSON.stringify(r));
await browser.close();
