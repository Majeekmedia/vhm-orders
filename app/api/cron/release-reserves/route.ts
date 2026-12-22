/**
 * Reserve release sweep (FR-034).
 *
 * A refund reserve of 5% of each online payment is held for 7 days, then released
 * to the business's available balance automatically. This route finds every
 * `reserve_hold` that is older than the hold window and has no matching
 * `reserve_release`, and appends the release entry.
 *
 * Guarded by `CRON_SECRET` exactly like the idle-session sweep: this writes to the
 * money ledger, so it must never be callable by a stranger.
 *
 * Safe to run more than once: the release entry's reference is deterministic
 * (`reserve_release:<holdId>`) and the `ledger_entries_one_release_per_hold` index
 * allows at most one release per hold, so a repeated sweep is a no-op.
 */

import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getServiceClient } from '@/lib/supabase';
import { holdsDueForRelease, planReserveRelease, type LedgerEntryType } from '@/lib/ledger';

export const dynamic = 'force-dynamic';

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

/*
 * Vercel Cron invokes this route with GET; a POST-only handler would return 405 to
 * every scheduled run. GET is the cron entry; POST stays for manual/test calls.
 */
export async function GET(request: Request): Promise<NextResponse> {
  return handleSweep(request);
}

export async function POST(request: Request): Promise<NextResponse> {
  return handleSweep(request);
}

async function handleSweep(request: Request): Promise<NextResponse> {
  const expected = (process.env['CRON_SECRET'] ?? '').trim();
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : header;

  if (expected === '') {
    return NextResponse.json(
      { error: 'CRON_SECRET is not configured; the sweep is disabled.' },
      { status: 503 },
    );
  }
  if (!secretMatches(provided, expected)) {
    return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  }

  const supabase = getServiceClient();

  // Every reserve hold, and every hold id already released.
  const { data: holdRows } = await supabase
    .from('ledger_entries')
    .select('id, wallet_id, business_id, amount_kobo, created_at')
    .eq('entry_type', 'reserve_hold')
    .order('created_at')
    .limit(500)
    .returns<
      { id: string; wallet_id: string; business_id: string; amount_kobo: number; created_at: string }[]
    >();

  if ((holdRows ?? []).length === 0) {
    return NextResponse.json({ released: 0 }, { status: 200 });
  }

  const { data: releaseRows } = await supabase
    .from('ledger_entries')
    .select('releases_entry_id')
    .eq('entry_type', 'reserve_release')
    .not('releases_entry_id', 'is', null)
    .returns<{ releases_entry_id: string }[]>();

  const released = new Set((releaseRows ?? []).map((row) => row.releases_entry_id));

  const unreleasedRows = (holdRows ?? []).filter((row) => !released.has(row.id));
  const walletById = new Map(unreleasedRows.map((row) => [row.id, row.wallet_id] as const));

  const unreleased = unreleasedRows.map((row) => ({
    entryId: row.id,
    businessId: row.business_id,
    amountKobo: row.amount_kobo,
    createdAt: row.created_at,
  }));

  const due = holdsDueForRelease(unreleased, new Date());

  let releasedCount = 0;
  for (const hold of due) {
    const walletId = walletById.get(hold.entryId);
    if (walletId === undefined) continue;

    const plan = planReserveRelease({
      entryId: hold.entryId,
      businessId: hold.businessId,
      amountKobo: hold.amountKobo,
      createdAt: hold.createdAt,
    });

    // Running balance for readability only; the live balance is SUM(amount_kobo).
    const { data: opening } = await supabase
      .from('ledger_entries')
      .select('amount_kobo')
      .eq('wallet_id', walletId)
      .returns<{ amount_kobo: number }[]>();
    const running =
      (opening ?? []).reduce((sum, row) => sum + row.amount_kobo, 0) + plan.amountKobo;

    const { error } = await supabase.from('ledger_entries').insert({
      wallet_id: walletId,
      business_id: hold.businessId,
      entry_type: plan.entryType as LedgerEntryType,
      amount_kobo: plan.amountKobo,
      balance_after_kobo: running,
      memo: plan.memo,
      reference: plan.reference,
      releases_entry_id: plan.releasesEntryId ?? null,
    });

    if (!error) releasedCount += 1;
    else if (error.code !== '23505') {
      console.error('[cron] reserve release failed', { entryId: hold.entryId, code: error.code });
    }
  }

  return NextResponse.json({ due: due.length, released: releasedCount }, { status: 200 });
}
