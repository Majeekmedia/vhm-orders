/**
 * Wallet â€” balance, statement and payout request (FR-029, FR-032, FR-033, FR-034).
 *
 * Guard: `wallet.view`. The balance shown is **derived from the ledger**, not read
 * from the cached column â€” the ledger is the truth (design.md). If the cache and the
 * ledger disagree the ledger figure is shown and a warning is rendered, because a
 * silent disagreement is exactly the failure the ledger was chosen to prevent.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getConsoleContext } from '@/lib/console-context';
import { ConsoleBackLink } from '../back-link';
import { RelatedLinks } from '../related-links';
import { allows } from '@/lib/policy';
import { loadWallet } from '@/lib/wallet';
import { formatNaira } from '@/lib/money';
import { WalletViewScreen } from './wallet-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Wallet â€” Village Headmaster Orders',
  robots: { index: false, follow: false },
};

const ENTRY_LABEL: Record<string, string> = {
  order_payment: 'Online payment',
  commission: 'Platform commission',
  reserve_hold: 'Refund reserve held',
  reserve_release: 'Reserve released',
  refund: 'Refund',
  payout: 'Payout',
  payout_reversal: 'Payout reversed',
  adjustment: 'Adjustment',
};

export default async function WalletPage() {
  const context = await getConsoleContext();
  if (!context) notFound();
  if (!allows(context.actor, 'wallet.view')) notFound();

  const { business, actor } = context;
  const wallet = await loadWallet(business.id);

  const entries = wallet.entries.map((entry) => ({
    id: entry.id,
    label: ENTRY_LABEL[entry.entryType] ?? entry.entryType,
    amountFormatted: `${entry.amountKobo >= 0 ? '+' : 'âˆ’'}${formatNaira(Math.abs(entry.amountKobo))}`,
    positive: entry.amountKobo >= 0,
    memo: entry.memo,
    createdAt: entry.createdAt.slice(0, 16).replace('T', ' '),
  }));

  return (
    <main
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      <nav style={{ marginBottom: '1.5rem', fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
        <ConsoleBackLink actor={actor} current="/console/wallet" />
      </nav>

      <header style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Wallet</h1>
        <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Your balance, statement and payout requests. The balance is computed from every
          ledger entry â€” never edited by hand.
        </p>
      </header>

      {wallet.cacheMismatch && (
        <p
          role="alert"
          style={{
            margin: '0 0 1rem',
            padding: '0.75rem 1rem',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 8,
            color: 'var(--color-danger)',
            fontSize: '0.875rem',
          }}
        >
          The cached balance disagreed with the ledger. The ledger figure is shown. Please
          report this so the cache can be rebuilt.
        </p>
      )}

      <WalletViewScreen
        businessId={business.id}
        availableKobo={wallet.availableKobo}
        availableFormatted={formatNaira(wallet.availableKobo)}
        heldFormatted={formatNaira(wallet.heldReserveKobo)}
        totalOwedFormatted={formatNaira(wallet.totalOwedKobo)}
        minimumPayoutFormatted={formatNaira(wallet.minimumPayoutKobo)}
        minimumPayoutKobo={wallet.minimumPayoutKobo}
        canRequestPayout={allows(context.actor, 'payout.request')}
        entries={entries}
      />

      <RelatedLinks current="/console/wallet" />
    </main>
  );
}
