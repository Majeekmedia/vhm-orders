/**
 * Wallet reads (FR-029, FR-032, FR-033, FR-034).
 *
 * ## The balance is derived from the ledger
 *
 * `wallets.cached_balance_kobo` is a cache the database trigger keeps in step with
 * the ledger. The wallet screen must not trust it, so the loader reads the ledger
 * entries and calls `deriveWalletBalance` — the same pure function the tests pin.
 * If the cache and the ledger ever disagree, this returns the ledger figure, because
 * the ledger wins (design.md).
 */

import { getServiceClient } from './supabase';
import { deriveWalletBalance, type LedgerEntryType } from './ledger';

export interface WalletEntryView {
  readonly id: string;
  readonly entryType: LedgerEntryType;
  readonly amountKobo: number;
  readonly memo: string;
  readonly reference: string;
  readonly createdAt: string;
  readonly orderId: string | null;
}

export interface WalletView {
  readonly availableKobo: number;
  readonly heldReserveKobo: number;
  readonly totalOwedKobo: number;
  readonly entries: readonly WalletEntryView[];
  /** True when the cached column disagrees with the ledger (a warning to show). */
  readonly cacheMismatch: boolean;
  readonly minimumPayoutKobo: number;
}

const LEDGER_PAGE = 100;

export async function loadWallet(businessId: string): Promise<WalletView> {
  const supabase = getServiceClient();

  const { data: wallet } = await supabase
    .from('wallets')
    .select('id, cached_balance_kobo')
    .eq('business_id', businessId)
    .maybeSingle<{ id: string; cached_balance_kobo: number }>();

  const { data: businessRow } = await supabase
    .from('businesses')
    .select('payout_min_kobo')
    .eq('id', businessId)
    .maybeSingle<{ payout_min_kobo: number | null }>();

  const minimumPayoutKobo = businessRow?.payout_min_kobo ?? 500_000;

  if (!wallet) {
    return {
      availableKobo: 0,
      heldReserveKobo: 0,
      totalOwedKobo: 0,
      entries: [],
      cacheMismatch: false,
      minimumPayoutKobo,
    };
  }

  const { data: rows } = await supabase
    .from('ledger_entries')
    .select('id, entry_type, amount_kobo, memo, reference, created_at, order_id, releases_entry_id')
    .eq('wallet_id', wallet.id)
    .order('created_at', { ascending: false })
    .limit(LEDGER_PAGE)
    .returns<
      {
        id: string;
        entry_type: LedgerEntryType;
        amount_kobo: number;
        memo: string;
        reference: string;
        created_at: string;
        order_id: string | null;
        releases_entry_id: string | null;
      }[]
    >();

  const allEntries = rows ?? [];

  /*
   * The balance must be computed over the WHOLE ledger, not just the 100 rows the
   * page displays. Fetch the minimal fields for every entry and derive from them.
   */
  const { data: sumRows } = await supabase
    .from('ledger_entries')
    .select('entry_type, amount_kobo, id, releases_entry_id')
    .eq('wallet_id', wallet.id)
    .returns<
      { id: string; entry_type: LedgerEntryType; amount_kobo: number; releases_entry_id: string | null }[]
    >();

  const balance = deriveWalletBalance(
    (sumRows ?? []).map((row) => ({
      id: row.id,
      entryType: row.entry_type,
      amountKobo: row.amount_kobo,
      releasesEntryId: row.releases_entry_id,
    })),
  );

  return {
    availableKobo: balance.availableKobo,
    heldReserveKobo: balance.heldReserveKobo,
    totalOwedKobo: balance.totalOwedKobo,
    entries: allEntries.map((row) => ({
      id: row.id,
      entryType: row.entry_type,
      amountKobo: row.amount_kobo,
      memo: row.memo,
      reference: row.reference,
      createdAt: row.created_at,
      orderId: row.order_id,
    })),
    cacheMismatch: wallet.cached_balance_kobo !== balance.availableKobo,
    minimumPayoutKobo,
  };
}
