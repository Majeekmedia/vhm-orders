'use client';

/**
 * Guest order history viewer (per device, 6-hour expiry).
 *
 * Reads the list the status page recorded in localStorage and shows each order as a
 * link back to its public status page. The list is the guest's to clear: a button
 * wipes it immediately. Nothing here is authoritative - the status page still reads
 * the order from the server by its own token.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, EmptyState } from '@/components/ui';
import {
  GUEST_HISTORY_KEY,
  guestHistoryExpiryText,
  parseGuestHistory,
  pruneGuestHistory,
  type GuestOrderEntry,
} from '@/lib/guest-history';

export function GuestOrdersView() {
  const [entries, setEntries] = useState<GuestOrderEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(GUEST_HISTORY_KEY);
      const kept = pruneGuestHistory(parseGuestHistory(raw));
      // Write the pruned list back so expired entries are actually removed.
      window.localStorage.setItem(GUEST_HISTORY_KEY, JSON.stringify(kept));
      setEntries(kept);
    } catch {
      setEntries([]);
    }
    setLoaded(true);
  }, []);

  function clear() {
    try {
      window.localStorage.removeItem(GUEST_HISTORY_KEY);
    } catch {
      // nothing to clear
    }
    setEntries([]);
  }

  if (!loaded) return null;

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
        {guestHistoryExpiryText()}
      </p>

      <Card>
        {entries.length === 0 ? (
          <EmptyState>
            <p style={{ margin: 0, fontWeight: 'var(--weight-semibold)', color: 'var(--color-text)' }}>
              No orders saved on this device
            </p>
            <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-base)' }}>
              Orders you place here appear on this list for 6 hours.
            </p>
          </EmptyState>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {entries.map((entry, index) => (
              <li
                key={entry.statusToken}
                style={{
                  borderBottom:
                    index === entries.length - 1 ? 'none' : '1px solid var(--color-border)',
                }}
              >
                <Link
                  href={`/${entry.businessSlug}/order/${entry.statusToken}`}
                  className="focus-ring"
                  style={{
                    display: 'grid',
                    gap: '0.125rem',
                    padding: 'var(--space-3) var(--space-4)',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  <span style={{ fontWeight: 'var(--weight-semibold)', fontSize: 'var(--text-md)' }}>
                    {entry.reference}
                  </span>
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                    {entry.businessName}
                  </span>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-subtle)' }}>
                    Placed {new Date(entry.placedAt).toLocaleString()}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {entries.length > 0 && (
        <button
          type="button"
          onClick={clear}
          className="focus-ring"
          style={{
            justifySelf: 'start',
            padding: 'var(--space-2) var(--space-4)',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border-strong)',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--color-text)',
            cursor: 'pointer',
          }}
        >
          Clear this history
        </button>
      )}
    </div>
  );
}
