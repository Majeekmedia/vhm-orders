/**
 * End-to-end journey: guest orders -> status page -> staff board -> reconnect -> offline replay.
 *
 * ## What this proves (and why it is a browser test, not another HTTP test)
 *
 * Everything below was already proved piece by piece: place-order by DB tests, the board
 * poll and replay by HTTP/unit tests, the status page by a DB test. What none of them
 * proved is that a *person* can do it: that the buttons exist, that a client-side poll
 * actually fires on a timer, that the offline interception really cancels a form submit,
 * and that an action queued while offline is applied once when the network returns.
 *
 * ## The journey
 *
 *   1. The staff board is opened first (FR-038: "a board open on a tablet").
 *   2. A guest scans the VENUE QR (client decision 2026-12-24: one QR per venue).
 *      The venue asks which table they are at (venues.ask_table_on_scan), the guest
 *      answers, then adds a dish and checks out. The order is created pending_payment
 *      and the guest is sent to Paystack (the redirect is stubbed out). There is no
 *      cash choice - online payment is the only path (2026-12-22).
 *   3. The payment is confirmed (simulated - the Paystack webhook would do this).
 *   4. The board shows the paid order, highlighted NEW, within one poll (<= 5 s); staff
 *      accept it.
 *   5. The guest opens the status page (FR-063).
 *   6. The status page flips to "Accepted" on its own (<= 4 s poll), then "Being prepared".
 *   7. The staff device goes offline; "Mark ready" is queued (FR-065) with a visible banner.
 *   8. The device comes back; the queue drains, the order is ready once, status shows "Ready".
 *
 * The test creates its own service point (a fresh table) and removes it and its orders
 * afterwards, so the demo tenant is left as it was found.
 */

import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env['NEXT_PUBLIC_SUPABASE_URL'] ?? '';
const SERVICE_KEY = process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? '';
const LOGIN_EMAIL = process.env['CONSOLE_TEST_EMAIL'] ?? '';
const LOGIN_PASSWORD = process.env['CONSOLE_TEST_PASSWORD'] ?? '';
const SLUG = 'zema';

const configured =
  SUPABASE_URL !== '' && SERVICE_KEY !== '' && LOGIN_EMAIL !== '' && LOGIN_PASSWORD !== '';

let admin: SupabaseClient;
let businessId = '';
let venueId = '';
let pointId = '';
let qrToken = '';
let venueQrToken = '';
let simpleItemName = '';

test.describe('M5+M6 — guest orders, board, status page, offline queue', () => {
  test.skip(!configured, 'needs Supabase keys and CONSOLE_TEST_EMAIL/PASSWORD in .env.local');

  test.beforeAll(async () => {
    admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

    const { data: business } = await admin
      .from('businesses')
      .select('id')
      .eq('slug', SLUG)
      .maybeSingle<{ id: string }>();
    businessId = business?.id ?? '';

    const { data: venue } = await admin
      .from('venues')
      .select('id, qr_token')
      .eq('business_id', businessId)
      .eq('slug', 'main-restaurant')
      .maybeSingle<{ id: string; qr_token: string }>();
    venueId = venue?.id ?? '';
    venueQrToken = venue?.qr_token ?? '';

    /*
     * A fresh table for this run. A unique label avoids the (venue_id, label) unique
     * index; status 'active' means the QR entry accepts orders (FR-016).
     */
    const { data: point, error: pointError } = await admin
      .from('service_points')
      .insert({
        venue_id: venueId,
        business_id: businessId,
        kind: 'table',
        label: `E2E Table ${Date.now().toString(36)}`,
        status: 'active',
      })
      .select('id, qr_token')
      .single<{ id: string; qr_token: string }>();
    expect(pointError, pointError?.message).toBeNull();
    pointId = point!.id;
    qrToken = point!.qr_token;

    // Pick an active, untracked item with no variants or modifier groups: the quick-add
    // button adds it in one tap, which is what the journey needs.
    const { data: items } = await admin
      .from('menu_items')
      .select('id, name, category_id')
      .eq('business_id', businessId)
      .eq('status', 'active')
      .eq('is_stock_tracked', false);
    const { data: categories } = await admin
      .from('menu_categories')
      .select('id')
      .eq('business_id', businessId)
      .eq('status', 'active');
    const activeCategories = new Set((categories ?? []).map((row) => row.id as string));
    const { data: variants } = await admin.from('menu_variants').select('item_id');
    const { data: modifierLinks } = await admin.from('item_modifier_groups').select('item_id');
    const withChoices = new Set<string>([
      ...(variants ?? []).map((row) => row.item_id as string),
      ...(modifierLinks ?? []).map((row) => row.item_id as string),
    ]);
    const simple = (items ?? []).find(
      (item) =>
        activeCategories.has(item.category_id as string) &&
        !withChoices.has(item.id as string),
    );
    simpleItemName = (simple?.name as string | undefined) ?? '';
    expect(simpleItemName, 'the demo tenant needs one simple active menu item').not.toBe('');
  });

  test.afterAll(async () => {
    if (!pointId || !admin) return;
    // Remove only what this run created, in dependency order. Check the error: a refused
    // delete (e.g. the append-only trigger) must fail loudly rather than leak a row.
    const orders = await admin.from('orders').delete().eq('service_point_id', pointId);
    if (orders.error) throw new Error(`E2E cleanup: orders delete failed: ${orders.error.message}`);
    const sessions = await admin.from('order_sessions').delete().eq('service_point_id', pointId);
    if (sessions.error) throw new Error(`E2E cleanup: sessions delete failed: ${sessions.error.message}`);
    const point = await admin.from('service_points').delete().eq('id', pointId);
    if (point.error) throw new Error(`E2E cleanup: point delete failed: ${point.error.message}`);
  });

  test('a guest order reaches an open board, the status page follows it, and an offline action replays once', async ({
    page,
    context,
  }) => {
    // ── 1. The staff board is open before the guest orders (FR-038) ──────────
    const board = await context.newPage();
    await signInToBoard(board);
    await expect(board.locator('h1', { hasText: 'Orders' })).toBeVisible();
    // The board reports itself live (the poll loop is running, not just a static render).
    await expect(board.getByRole('status').filter({ hasText: 'Live' }).first()).toBeVisible();

    // ── 2. A guest scans the VENUE QR, answers "which table?", picks a dish ─────
    //
    // Client decision 2026-12-24: one QR per venue. Scanning it opens the venue menu and,
    // because this venue asks, a dialog for the table number. The guest picks the fresh
    // table this test created.
    expect(venueQrToken, 'the venue must have its own QR token').toBeTruthy();
    await page.goto(`/${SLUG}/t/${venueQrToken}`);

    const askDialog = page.getByRole('dialog', { name: /which table/i });
    await expect(askDialog, 'the venue QR asks which table the guest is at').toBeVisible({
      timeout: 20_000,
    });
    await askDialog.locator('#ask-table-choice').selectOption(pointId);
    await askDialog.getByRole('button', { name: /Continue to the menu/i }).click();

    await expect(page).toHaveURL(new RegExp(`table=${pointId}`));
    await expect(page.locator('h1')).toHaveText('Our Menu');
    await page.getByRole('button', { name: `Add ${simpleItemName} to the order` }).first().click();
    await page.getByRole('button', { name: /Review/ }).click();

    /*
     * Client decision 2026-12-22: every order is paid online. There is no cash choice on
     * the cart any more - assert the whole payment-timing UI is gone before checking out.
     */
    const basket = page.getByRole('dialog', { name: 'Your order' });
    await expect(basket.getByText(/How would you like to pay/i)).toHaveCount(0);
    await expect(basket.getByText(/cash/i)).toHaveCount(0);

    /*
     * The order is created on submit and the guest is redirected to Paystack, so the
     * confirmation screen is never seen in a real run. Record the redirect target instead
     * of letting the browser leave, so the test can still read the order it created from
     * the database and open the status page itself.
     */
    let paystackRedirect = '';
    await page.route(/paystack\.com/i, (route) => {
      paystackRedirect = route.request().url();
      // Hold the request: the browser stays on our page (no error screen), but the
      // popup/navigation attempt is still observable and provable.
      return new Promise<void>(() => {
        /* never resolves - the navigation is abandoned when the page closes */
      });
    });

    await basket.locator('#customerName').fill('E2E Guest');
    await basket.getByRole('button', { name: /^Pay / }).click();

    // The guest was sent to Paystack. Give the client-side effect a moment to fire.
    await expect
      .poll(() => paystackRedirect, { timeout: 20_000 })
      .toContain('paystack.com');

    /*
     * Read the order the guest created. The reference is generated server-side, so the
     * newest order on this run's own service point is the one just placed. The table the
     * guest answered in the dialog is what lands on the order, so this is also the proof
     * that the ask-table answer was recorded.
     */
    const { data: placedOrder } = await admin
      .from('orders')
      .select('id, reference, payment_status, payment_method, status_token, service_point_id')
      .eq('service_point_id', pointId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single<{
        id: string;
        reference: string;
        payment_status: string;
        payment_method: string | null;
        status_token: string | null;
        service_point_id: string | null;
      }>();
    expect(placedOrder, 'the checkout must have created exactly one order').toBeTruthy();
    const reference = placedOrder!.reference;
    expect(reference).toMatch(/^ORD-\d{6}-\d{5}$/);

    // A new online order: waiting for payment, method online - never unpaid/cash.
    expect(placedOrder!.payment_status, 'a new online order starts as pending_payment').toBe(
      'pending_payment',
    );
    expect(placedOrder!.payment_method, 'the only payment path is online').toBe('online');
    expect(placedOrder!.service_point_id, 'the table answered in the dialog is on the order').toBe(
      pointId,
    );

    // ── 3. Payment confirmed (simulates the verified Paystack webhook) ───────
    await admin.from('payments').update({ status: 'success' }).eq('order_id', placedOrder!.id);
    await admin
      .from('orders')
      .update({ payment_status: 'paid' })
      .eq('id', placedOrder!.id);

    // ── 4. The board picks the order up and marks it NEW (no interaction) ─────
    const card = board.locator('article').filter({ hasText: reference });
    await expect(card, 'the new order should appear on the open board within one poll').toBeVisible({
      timeout: 15_000,
    });
    await expect(card, 'a newly arrived ticket is highlighted NEW until acknowledged').toContainText(
      'NEW',
    );

    // ── 4. The guest opens the status page (FR-063) ───────────────────────────
    await page.goto(`/${SLUG}/order/${placedOrder!.status_token}`);
    await expect(page).toHaveURL(new RegExp(`/${SLUG}/order/[0-9a-f]{32}`));
    await expect(page.locator('h1')).toHaveText('Order received');

    // ── 5. Staff accept the paid order (it is now paid, no cash step) ───────
    const acceptButton = card.getByRole('button', { name: 'Accept' });
    await expect(acceptButton).toBeEnabled({ timeout: 15_000 });
    await acceptButton.click();
    // The status page polls every 4 s; give it one poll plus margin (no manual refresh).
    await expect(page.locator('h1'), 'status page follows the board on its own').toHaveText(
      'Accepted',
      { timeout: 15_000 },
    );

    // The board refreshes on its own poll (<= 5 s); wait for the next stage's button.
    const prepareButton = card.getByRole('button', { name: 'Start preparing' });
    await expect(prepareButton).toBeVisible({ timeout: 15_000 });
    await prepareButton.click();
    await expect(page.locator('h1')).toHaveText('Being prepared', { timeout: 15_000 });

    // ── 6. Offline: the next action is queued, then replayed once (FR-065) ───
    const markReadyButton = card.getByRole('button', { name: 'Mark ready' });
    await expect(markReadyButton).toBeVisible({ timeout: 15_000 });

    await context.setOffline(true);
    await expect(board.getByText(/Offline - reconnecting/)).toBeVisible({ timeout: 15_000 });

    await markReadyButton.click();
    await expect(board.getByText(/1 action queued/)).toBeVisible();

    await context.setOffline(false);
    // The queue drains and the status page shows the order is ready.
    await expect(board.getByText(/action[s]? queued/)).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('h1')).toHaveText('Ready', { timeout: 20_000 });

    // Applied once: the order is ready in the database, with one ready transition.
    const { data: order } = await admin
      .from('orders')
      .select('id, fulfilment_status, payment_status')
      .eq('reference', reference)
      .single<{ id: string; fulfilment_status: string; payment_status: string }>();
    expect(order?.fulfilment_status).toBe('ready');
    expect(order?.payment_status).toBe('paid');

    const { count } = await admin
      .from('order_status_events')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', order!.id)
      .eq('to_status', 'ready');
    expect(count, 'the replayed action must be applied exactly once').toBe(1);
  });

  test('a signed-out visitor cannot open the staff board', async ({ page }) => {
    const response = await page.goto('/console/orders');
    expect(response?.status(), 'the board must not be reachable without a session').toBe(404);
  });
});

/** Sign in through the real login form and land on the console. */
async function signInToBoard(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(LOGIN_EMAIL);
  await page.getByLabel('Password').fill(LOGIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/console/, { timeout: 30_000 });

  await page.goto('/console/orders');
  await expect(page.locator('h1', { hasText: 'Orders' })).toBeVisible({ timeout: 30_000 });
}
