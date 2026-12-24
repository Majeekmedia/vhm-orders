/**
 * Per-device guest order history (pure).
 *
 * A guest has no account, so the only thing that remembers their orders is the
 * browser they used. This module holds the rules for that list so the recorder, the
 * viewer and the tests agree:
 *
 *   - each entry is the order's public status token plus a little display data,
 *   - entries expire 6 hours after they were placed,
 *   - expiry is applied on READ (not by a timer), so a closed tab still expires,
 *   - a guest can clear the whole list at will,
 *   - the browser's clock is the only clock available, so a corrupt entry is dropped
 *     rather than trusted.
 *
 * The list is never authoritative for anything but "show me the link again": the
 * public status page still re-reads the order from the server by its own token.
 */

/** How long a guest's history entry is kept on the device. */
export const GUEST_HISTORY_TTL_MS = 6 * 60 * 60 * 1000;

/** The localStorage key. Bump the version suffix if the shape ever changes. */
export const GUEST_HISTORY_KEY = 'vhm_guest_orders_v1';

export interface GuestOrderEntry {
  readonly statusToken: string;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly reference: string;
  /** ISO time the order was placed. Drives the 6-hour expiry. */
  readonly placedAt: string;
}

function isEntry(value: unknown): value is GuestOrderEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['statusToken'] === 'string' &&
    v['statusToken'] !== '' &&
    typeof v['businessSlug'] === 'string' &&
    typeof v['businessName'] === 'string' &&
    typeof v['reference'] === 'string' &&
    typeof v['placedAt'] === 'string' &&
    !Number.isNaN(new Date(v['placedAt']).getTime())
  );
}

/** Parse whatever is in storage, dropping anything malformed. Never throws. */
export function parseGuestHistory(raw: string | null): GuestOrderEntry[] {
  if (raw === null || raw === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isEntry);
  } catch {
    return [];
  }
}

/**
 * Drop entries older than the TTL relative to `now`.
 *
 * Also de-duplicates by status token (the same order recorded twice keeps the first
 * occurrence), so a refresh cannot grow the list.
 */
export function pruneGuestHistory(
  entries: readonly GuestOrderEntry[],
  now: Date = new Date(),
): GuestOrderEntry[] {
  const cutoff = now.getTime() - GUEST_HISTORY_TTL_MS;
  const seen = new Set<string>();
  const kept: GuestOrderEntry[] = [];
  for (const entry of entries) {
    const placed = new Date(entry.placedAt).getTime();
    if (Number.isNaN(placed) || placed < cutoff) continue;
    if (seen.has(entry.statusToken)) continue;
    seen.add(entry.statusToken);
    kept.push(entry);
  }
  return kept.sort((a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime());
}

/** Add or refresh one entry, then prune. Newest first. */
export function addGuestOrder(
  entries: readonly GuestOrderEntry[],
  entry: GuestOrderEntry,
  now: Date = new Date(),
): GuestOrderEntry[] {
  const without = entries.filter((existing) => existing.statusToken !== entry.statusToken);
  return pruneGuestHistory([entry, ...without], now);
}

/** Remove one entry by token (a guest dismissing a single order). */
export function removeGuestOrder(entries: readonly GuestOrderEntry[], statusToken: string): GuestOrderEntry[] {
  return entries.filter((entry) => entry.statusToken !== statusToken);
}

/** Wall-clock time the oldest entry expires, for the on-screen notice. */
export function guestHistoryExpiryText(now: Date = new Date()): string {
  return `Saved on this device only. Each order disappears from this list ${Math.round(
    GUEST_HISTORY_TTL_MS / (60 * 60 * 1000),
  )} hours after it was placed.`;
}
