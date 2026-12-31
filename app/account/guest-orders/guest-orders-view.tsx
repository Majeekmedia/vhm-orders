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
import { Card } from '@/components/ui';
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
      <p className="vhu-hint" style={{ fontSize: '0.8125rem' }}>
        {guestHistoryExpiryText()}
      </p>

      <Card style={{ overflow: 'hidden' }}>
        {entries.length === 0 ? (
          <div className="vhu-empty">
            <div style={{ maxWidth: '26rem' }}>
              <strong>No orders saved on this device</strong>
              <p>Orders you place here appear on this list for 6 hours.</p>
            </div>
          </div>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {entries.map((entry) => (
              <li key={entry.statusToken} className="vhu-row">
                <Link
                  href={`/${entry.businessSlug}/order/${entry.statusToken}`}
                  className="vhu-row-link"
                  style={{ display: 'grid', gap: '0.125rem' }}
                >
                  <span className="vhu-row-ref">{entry.reference}</span>
                  <span className="vhu-row-meta">{entry.businessName}</span>
                  <span className="vhu-row-meta">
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
          className="vhu-btn vhu-btn-secondary"
          style={{ justifySelf: 'start' }}
        >
          Clear this history
        </button>
      )}
    </div>
  );
}
