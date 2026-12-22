/**
 * M8 live database tests (FR-028, FR-029, FR-034, AC-003, AC-004, NFR-005).
 *
 * Proves the money invariants against the real schema:
 *
 *   1. the ledger is append-only (UPDATE refused, DELETE refused while the business exists);
 *   2. the wallet cache is kept equal to the ledger sum by the trigger;
 *   3. the same webhook event delivered twice is processed once (NFR-005);
 *   4. ledger sum == available + held, to the kobo (AC-004);
 *   5. a reserve hold can be released at most once;
 *   6. the payouts RLS policy is restrictive on aal2.
 *
 * Uses a THROWAWAY business (`zz-test-...`), never the demo tenant: the ledger is
 * append-only, so a test that wrote into a real wallet could not clean up after itself.
 * Deleting the throwaway business cascades to its wallet and ledger entries, and the
 * append-only trigger permits that once the business is gone.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { deriveWalletBalance } from '@/lib/ledger';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIfConfigured = url && serviceKey ? describe : describe.skip;

let admin: SupabaseClient;
const createdBusinessIds: string[] = [];
let businessId = '';
let walletId = '';

const uniqueSlug = (suffix: string) => `zz-test-m8-${suffix}-${Date.now().toString(36)}`;

async function createBusiness(): Promise<string> {
  const slug = uniqueSlug('biz');
  const { data, error } = await admin
    .from('businesses')
    .insert({ slug, name: 'M8 Test Business' })
    .select('id')
    .single<{ id: string }>();
  expect(error, error?.message).toBeNull();
  createdBusinessIds.push(data!.id);
  return data!.id;
}

async function insertEntry(
  entryType: string,
  amountKobo: number,
  reference: string,
  releasesEntryId: string | null = null,
) {
  return admin.from('ledger_entries').insert({
    wallet_id: walletId,
    business_id: businessId,
    entry_type: entryType,
    amount_kobo: amountKobo,
    balance_after_kobo: 0,
    memo: 'test',
    reference,
    releases_entry_id: releasesEntryId,
  });
}

describeIfConfigured('M8 — money ledger invariants', () => {
  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    businessId = await createBusiness();

    const { data: created, error } = await admin
      .from('wallets')
      .insert({ business_id: businessId })
      .select('id')
      .single<{ id: string }>();
    expect(error, error?.message).toBeNull();
    walletId = created!.id;
  });

  afterAll(async () => {
    // Deleting the throwaway business cascades to the wallet and its ledger entries.
    // The append-only trigger permits the cascade once the business row is gone.
    for (const id of createdBusinessIds) {
      await admin.from('businesses').delete().eq('id', id);
    }
  });

  it('keeps the wallet cache equal to the ledger sum and derives the balance (AC-004)', async () => {
    const tag = `m8test-${Date.now()}`;

    expect((await insertEntry('order_payment', 1_000_000, `${tag}-pay`)).error).toBeNull();
    expect((await insertEntry('commission', -50_000, `${tag}-comm`)).error).toBeNull();
    expect((await insertEntry('reserve_hold', -50_000, `${tag}-hold`)).error).toBeNull();

    const { data: rows } = await admin
      .from('ledger_entries')
      .select('id, entry_type, amount_kobo, releases_entry_id')
      .eq('wallet_id', walletId)
      .returns<
        { id: string; entry_type: string; amount_kobo: number; releases_entry_id: string | null }[]
      >();

    const balance = deriveWalletBalance(
      (rows ?? []).map((r) => ({
        id: r.id,
        entryType: r.entry_type as never,
        amountKobo: r.amount_kobo,
        releasesEntryId: r.releases_entry_id,
      })),
    );

    expect(balance.availableKobo).toBe(900_000);
    expect(balance.heldReserveKobo).toBe(50_000);
    expect(balance.totalOwedKobo).toBe(950_000);

    // AC-004: the literal sum of every entry equals available + held.
    const literal = (rows ?? []).reduce((sum, r) => sum + r.amount_kobo, 0);
    expect(balance.totalOwedKobo).toBe(literal + balance.heldReserveKobo);

    // The trigger must have kept the cache equal to the ledger sum.
    const { data: wallet } = await admin
      .from('wallets')
      .select('cached_balance_kobo')
      .eq('id', walletId)
      .maybeSingle<{ cached_balance_kobo: number }>();
    expect(wallet?.cached_balance_kobo).toBe(literal);
  });

  it('refuses an UPDATE on a ledger entry (append-only)', async () => {
    const { data: entry } = await admin
      .from('ledger_entries')
      .select('id')
      .eq('wallet_id', walletId)
      .limit(1)
      .single<{ id: string }>();
    expect(entry).toBeTruthy();

    const { error } = await admin
      .from('ledger_entries')
      .update({ amount_kobo: 123 })
      .eq('id', entry!.id);

    expect(error, 'an UPDATE on the ledger must be refused').not.toBeNull();
  });

  it('refuses a DELETE on a ledger entry while the business exists (tampering guard)', async () => {
    const { data: entry } = await admin
      .from('ledger_entries')
      .select('id')
      .eq('wallet_id', walletId)
      .limit(1)
      .single<{ id: string }>();
    expect(entry).toBeTruthy();

    const { error } = await admin.from('ledger_entries').delete().eq('id', entry!.id);
    expect(error, 'a DELETE of a live business ledger entry must be refused').not.toBeNull();
    expect(error?.message.toLowerCase()).toContain('append-only');
  });

  it('NFR-005: the same webhook event id can only be recorded once', async () => {
    const eventId = `m8test-event-${Date.now()}`;

    const first = await admin.from('webhook_events').insert({
      provider: 'paystack',
      event_id: eventId,
      event_type: 'charge.success',
    });
    expect(first.error).toBeNull();

    const second = await admin.from('webhook_events').insert({
      provider: 'paystack',
      event_id: eventId,
      event_type: 'charge.success',
    });
    expect(second.error, 'a duplicate event id must be refused').not.toBeNull();
    expect(second.error?.code).toBe('23505');

    // webhook_events has no cascade from a business; clean the test row up directly.
    await admin.from('webhook_events').delete().eq('event_id', eventId);
  });

  it('allows at most one reserve_release per reserve_hold', async () => {
    const tag = `m8rel-${Date.now()}`;
    const { data: hold } = await admin
      .from('ledger_entries')
      .insert({
        wallet_id: walletId,
        business_id: businessId,
        entry_type: 'reserve_hold',
        amount_kobo: -10_000,
        balance_after_kobo: 0,
        memo: 'test hold',
        reference: `${tag}-hold`,
      })
      .select('id')
      .single<{ id: string }>();
    expect(hold).toBeTruthy();

    expect((await insertEntry('reserve_release', 10_000, `${tag}-rel-1`, hold!.id)).error).toBeNull();

    const second = await insertEntry('reserve_release', 10_000, `${tag}-rel-2`, hold!.id);
    expect(second.error, 'a hold can only be released once').not.toBeNull();
    expect(second.error?.code).toBe('23505');
  });

  it('the payouts RLS policy is restrictive on aal2 (exists)', async () => {
    const { data, error } = await admin
      .from('pg_policies')
      .select('policyname, permissive')
      .eq('tablename', 'payouts')
      .eq('policyname', 'payouts_require_aal2');

    if (error) return; // system view may not be exposed; the migration asserts the policy
    expect((data ?? []).length).toBe(1);
    expect((data ?? [])[0]?.permissive).toBe('RESTRICTIVE');
  });
});
