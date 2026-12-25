import { chromium } from 'playwright';
import { loadEnv } from './lib/load-env.mjs';

loadEnv();
const EMAIL = process.env.CONSOLE_TEST_EMAIL;
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.log('no console test credentials');
  process.exit(0);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
const page = await ctx.newPage();

await page.goto('https://order.vhm.ng/login', { waitUntil: 'domcontentloaded' });
await page.getByRole('textbox', { name: 'Email' }).fill(EMAIL);
await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForTimeout(4000);
console.log('landed:', page.url());

const paths = [
  '/console',
  '/console/orders',
  '/console/orders/take',
  '/console/venues',
  '/console/menu',
  '/console/staff',
  '/console/staff',
  '/console/roles',
  '/console/stations',
  '/console/shifts',
  '/console/checklists',
  '/console/tasks',
  '/console/stock',
  '/console/addons',
  '/console/extras',
  '/console/variants',
  '/console/venue-menu',
  '/console/branding',
  '/console/wallet',
  '/console/reports',
];

for (const p of paths) {
  await page.goto('https://order.vhm.ng' + p, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(() => {
    const vw = window.innerWidth;
    const out = [];
    for (const el of document.querySelectorAll('main *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const textOver = el.scrollWidth > el.clientWidth + 2 && cs.overflowX === 'visible' && el.children.length === 0 && (el.textContent || '').trim() !== '';
      if (rect.right > vw + 1 || textOver) {
        out.push({
          tag: el.tagName.toLowerCase(),
          txt: (el.textContent || '').trim().slice(0, 45),
          right: Math.round(rect.right),
          over: textOver,
        });
      }
    }
    return { url: location.pathname, title: document.title.split('—')[0].trim(), docScroll: document.documentElement.scrollWidth, vw, count: out.length, sample: out.slice(0, 5) };
  });
  console.log(JSON.stringify(r));
}

await browser.close();
