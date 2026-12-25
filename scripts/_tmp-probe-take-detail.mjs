import { chromium } from 'playwright';
import { loadEnv } from './lib/load-env.mjs';

loadEnv();
const EMAIL = process.env.CONSOLE_TEST_EMAIL;
const PASSWORD = process.env.CONSOLE_TEST_PASSWORD;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
const page = await ctx.newPage();

await page.goto('https://order.vhm.ng/login', { waitUntil: 'domcontentloaded' });
await page.getByRole('textbox', { name: 'Email' }).fill(EMAIL);
await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForTimeout(3500);

await page.goto('https://order.vhm.ng/console/orders/take', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);

const detail = await page.evaluate(() => {
  const vw = window.innerWidth;
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 0.5) {
      const parent = el.parentElement;
      const pr = parent ? parent.getBoundingClientRect() : null;
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || '').slice(0, 50),
        txt: (el.textContent || '').trim().slice(0, 50),
        left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width),
        parent: parent ? `${parent.tagName.toLowerCase()} ${Math.round(pr.width)}w` : null,
        style: `${cs.display} ${cs.gridTemplateColumns} ${cs.flexWrap} ${cs.whiteSpace} ${cs.minWidth} ${cs.overflowX}`,
      });
    }
  }
  return { vw, docScroll: document.documentElement.scrollWidth, out: out.slice(0, 14) };
});
console.log(JSON.stringify(detail, null, 1));
await browser.close();
