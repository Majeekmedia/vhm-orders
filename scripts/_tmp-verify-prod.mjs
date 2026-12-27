import { loadEnv } from './lib/load-env.mjs';
loadEnv();
import { chromium } from 'playwright';
import { createHmac } from 'node:crypto';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

const rest = async (method, path, body) => {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: { ...headers, Prefer: 'return=representation' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) console.log('REST FAIL', method, path, text.slice(0, 200));
  return { ok: res.ok, data };
};
const auth = async (method, path, body) => {
  const res = await fetch(`${url}/auth/v1/${path}`, { method, headers: { ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, data };
};

function b32(s) {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of s.replace(/=+$/, '').toUpperCase()) bits += a.indexOf(ch).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret) {
  const c = Math.floor(Date.now() / 30000);
  const b = Buffer.alloc(8);
  b.writeUInt32BE(Math.floor(c / 2 ** 32), 0);
  b.writeUInt32BE(c >>> 0, 4);
  const h = createHmac('sha1', b32(secret)).update(b).digest();
  const o = h[h.length - 1] & 0xf;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
}

const tag = Date.now().toString(36);
const created = { businessId: null, userIds: [] };
let browser;

try {
  const biz = await rest('POST', 'businesses', { slug: `zz-verify-${tag}`.slice(0, 40), name: `Verify ${tag}`, status: 'active' });
  created.businessId = biz.data[0].id;
  const businessId = created.businessId;

  const roles = await rest('POST', 'roles', [
    { business_id: businessId, name: 'Waiter', is_preset: true },
    { business_id: businessId, name: 'Bartender', is_preset: false },
  ]);
  const waiter = roles.data.find((r) => r.name === 'Waiter');
  const bartender = roles.data.find((r) => r.name === 'Bartender');
  const ownerRole = await rest('POST', 'roles', [{ business_id: businessId, name: 'OwnerRole', is_preset: false }]);

  await rest('POST', 'role_permissions', [
    { role_id: ownerRole.data[0].id, permission: 'report.sales' },
    { role_id: ownerRole.data[0].id, permission: 'staff.manage' },
    { role_id: ownerRole.data[0].id, permission: 'order.read.all' },
    { role_id: waiter.id, permission: 'order.read.venue' },
    { role_id: waiter.id, permission: 'order.accept' },
    { role_id: waiter.id, permission: 'task.complete' },
    // Bartender like Alex's: NO order.read.* at all
    { role_id: bartender.id, permission: 'menu.read' },
    { role_id: bartender.id, permission: 'order.serve' },
  ]);

  const ownerEmail = `zz-verify-owner-${tag}@example.com`;
  const staffEmail = `zz-verify-staff-${tag}@example.com`;
  const password = `Verify-${tag}-Aa1!`;
  const u1 = await auth('POST', 'admin/users', { email: ownerEmail, password, email_confirm: true });
  const u2 = await auth('POST', 'admin/users', { email: staffEmail, password, email_confirm: true });
  created.userIds.push(u1.data.id, u2.data.id);

  await rest('POST', 'business_members', [
    { business_id: businessId, user_id: u1.data.id, role_id: ownerRole.data[0].id, display_name: 'Owner', status: 'active', is_owner: true },
    { business_id: businessId, user_id: u2.data.id, role_id: waiter.id, display_name: 'Blessing', status: 'active', is_owner: false },
  ]);

  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();

  // ── Owner signs in ─────────────────────────────────────────────────────
  await page.goto('https://order.vhm.ng/login', { waitUntil: 'domcontentloaded' });
  await page.fill('#email', ownerEmail);
  await page.fill('#password', password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(2500);

  // 1. Owner switches Blessing Waiter -> Bartender
  await page.goto('https://order.vhm.ng/console/staff', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.locator('select[id^="member-role-"]').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(2500); // let React hydrate before changing the select
  const select = page.locator('select[id^="member-role-"]').first();
  const bartenderValue = await select.locator('option', { hasText: 'Bartender' }).getAttribute('value');
  const changeBtn = page.getByRole('button', { name: 'Change role' }).first();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await select.selectOption(bartenderValue);
    await page.waitForTimeout(400);
    if (!(await changeBtn.isDisabled())) break;
  }
  await changeBtn.click();
  await page.waitForTimeout(2500);
  const statusText = (await page.locator('[role="status"]').allInnerTexts()).join(' | ');
  console.log('1) switch result:', statusText.slice(0, 120));

  await page.goto('https://order.vhm.ng/console/security', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  const secBody = await page.locator('body').innerText();
  console.log('2) security page loaded:', secBody.includes('Two-factor'));
  console.log('   shows Turn on two-factor:', secBody.includes('Turn on two-factor'));
  console.log('   header has Security link:', await page.locator('a[href="/console/security"]').count() > 0);

  // ── Staff (Blessing) signs in as the Bartender ────────────────────────
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page2 = await ctx2.newPage();
  await page2.goto('https://order.vhm.ng/login', { waitUntil: 'domcontentloaded' });
  await page2.fill('#email', staffEmail);
  await page2.fill('#password', password);
  await page2.click('button[type="submit"]');
  await page2.waitForTimeout(2500);
  console.log('3) bartender lands on:', page2.url());
  const b2 = await page2.locator('body').innerText();
  console.log('   sees explanation (not 404):', b2.includes('no console pages yet') || b2.includes('role has no console pages'));
  console.log('   sees Security nav?', await page2.locator('a[href="/console/security"]').count() > 0);

  // ── Owner turns on 2FA (enrol in the page via Supabase browser client) ─
  const enrolled = await page.evaluate(async () => {
    const mod = await import('/_next/static/chunks/' + '').catch(() => null);
    return Boolean(mod);
  }).catch(() => false);

  await page.goto('https://order.vhm.ng/console/security', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Turn on two-factor' }).click();
  await page.waitForTimeout(2500);
  const qrPresent = await page.locator('img[alt="Authenticator QR code"]').count();
  const secretText = await page.locator('code').innerText().catch(() => '');
  console.log('4) enrol started, qr:', qrPresent > 0, 'secret shown:', secretText.length > 0);
  if (secretText) {
    await page.fill('#mfa-code', totp(secretText));
    await page.getByRole('button', { name: 'Verify and turn on' }).click();
    await page.waitForTimeout(3000);
    const after = await page.locator('body').innerText();
    console.log('   two-factor now on:', after.includes('Two-factor is on') || after.includes('Turn off'));
  }

  // Fresh sign-in for the owner: must be redirected to the challenge.
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page3 = await ctx3.newPage();
  await page3.goto('https://order.vhm.ng/login', { waitUntil: 'domcontentloaded' });
  await page3.fill('#email', ownerEmail);
  await page3.fill('#password', password);
  await page3.click('button[type="submit"]');
  await page3.waitForTimeout(3500);
  console.log('5) fresh sign-in lands on:', page3.url());
  const body3 = await page3.locator('body').innerText();
  console.log('   shows challenge:', body3.includes('Two-factor verification') || body3.includes('6-digit code'));
  await page3.waitForTimeout(1500);
  await page3.fill('#console-mfa-code', '000000').catch(() => {});
  console.log('   challenge input present:', (await page3.locator('#console-mfa-code').count()) > 0);
} catch (err) {
  console.error('ERROR:', err.message);
} finally {
  if (browser) await browser.close();
  if (created.businessId) await rest('DELETE', `businesses?id=eq.${created.businessId}`);
  for (const id of created.userIds) await auth('DELETE', `admin/users/${id}`);
  console.log('cleanup done (throwaway business + users removed)');
}
