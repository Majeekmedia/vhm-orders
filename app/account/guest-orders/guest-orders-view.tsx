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
      <p style={{ margin: 0, fontSize: '0.8125rem', color: '#5c503d' }}>
        {guestHistoryExpiryText()}
      </p>

      {entries.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.875rem', color: '#5c503d' }}>
          No orders saved on this device. Orders you place here appear on this list for 6
          hours.
        </p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
          {entries.map((entry) => (
            <li
              key={entry.statusToken}
              style={{
                border: '1px solid #e9e0d2',
                borderRadius: 10,
                padding: '0.625rem 0.75rem',
                background: '#ffffff',
              }}
            >
              <Link
                href={`/${entry.businessSlug}/order/${entry.statusToken}`}
                style={{ textDecoration: 'none', color: 'inherit', display: 'grid', gap: '0.125rem' }}
              >
                <span style={{ fontWeight: 700, fontSize: '0.875rem' }}>{entry.reference}</span>
                <span style={{ fontSize: '0.8125rem', color: '#5c503d' }}>{entry.businessName}</span>
                <span style={{ fontSize: '0.75rem', color: '#8a7a62' }}>
                  Placed {new Date(entry.placedAt).toLocaleString()}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {entries.length > 0 && (
        <button
          type="button"
          onClick={clear}
          style={{
            justifySelf: 'start',
            padding: '0.5rem 0.875rem',
            background: 'none',
            border: '1px solid #d8cdbc',
            borderRadius: 8,
            fontSize: '0.8125rem',
            fontWeight: 600,
            color: '#1e160c',
            cursor: 'pointer',
          }}
        >
          Clear this history
        </button>
      )}
    </div>
  );
}
