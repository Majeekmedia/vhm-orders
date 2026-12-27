'use client';

/**
 * Live order board (FR-038 realtime, FR-039 sound, FR-040 survives reconnect).
 *
 * ## Why polling is the backbone
 *
 * Supabase Realtime is preferred when it works, but realtime is exactly the thing that
 * silently stops after a laptop sleeps or a venue's router drops. The board therefore
 * polls a small JSON endpoint (built from the same loader as the first render) every few
 * seconds, and re-polls immediately when the browser fires `online`. This means a
 * reconnect always re-reads the current queue from the server, including tickets
 * acknowledged during the gap — the FR-040 acceptance.
 *
 * ## New tickets are visibly new
 *
 * An order id that appears on a poll and was not on the previous snapshot is put in a
 * `newIds` set. Its card is highlighted until the staff member acts on it (the order
 * moves out of `new`) or dismisses it. This satisfies "new tickets are visually distinct
 * until acknowledged".
 *
 * ## Sound is opt-in per device
 *
 * Browsers block audio until the user interacts, so the sound toggle is a button that
 * starts it. The choice is remembered in localStorage. A short WebAudio chime plays on a
 * newly-arrived order; it uses no audio file, so nothing to download or cache.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { OrderBoard, type BoardOrderView, type BoardScopeHint, type BoardSessionView, type BoardStaffing } from './order-board';
import { getBrowserClient } from '@/lib/supabase-browser';
import {
  enqueue,
  newQueueId,
  pendingEntries,
  readQueue,
  rejectionReport,
  removeById,
  toActionPayload,
  writeQueue,
  type QueuedAction,
  type QueuedActionName,
} from '@/lib/offline-queue';

const POLL_MS = 5000;
const SOUND_KEY = 'vhm_board_sound';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) output[i] = rawData.charCodeAt(i);
  return output;
}

export interface BoardPayload {
  readonly orders: readonly BoardOrderView[];
  readonly sessions: readonly BoardSessionView[];
  readonly staffing: readonly BoardStaffing[];
  readonly stations: readonly { readonly id: string; readonly name: string }[];
}

export function LiveOrderBoard({
  initial,
  can,
  scopeHint,
}: {
  initial: BoardPayload;
  can: {
    readonly closeSession: boolean;
    readonly takeOrder: boolean;
  };
  /** Set when this board is limited to a station or a venue, so an empty board explains itself. */
  scopeHint?: BoardScopeHint | null;
}) {
  const [data, setData] = useState<BoardPayload>(initial);
  const [online, setOnline] = useState(true);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const [soundOn, setSoundOn] = useState(false);
  const [pushState, setPushState] = useState<'unknown' | 'unsupported' | 'off' | 'on' | 'denied'>(
    'unknown',
  );
  // FR-039: the station this device's alerts are pinned to ('' = every station).
  const [pushStation, setPushStation] = useState('');
  const [pushStationId, setPushStationId] = useState<string | null>(null);
  // FR-065: queued actions waiting for connectivity.
  const [queue, setQueue] = useState<QueuedAction[]>([]);
  const [reports, setReports] = useState<string[]>([]);

  // Ids that have already been shown — a poll adds any unseen id as "new".
  const seenRef = useRef<Set<string>>(new Set(initial.orders.map((order) => order.id)));

  useEffect(() => {
    try {
      setSoundOn(window.localStorage.getItem(SOUND_KEY) === '1');
    } catch {
      // storage blocked: sound simply stays off.
    }

    // FR-065: restore any actions queued before a reload.
    try {
      setQueue(readQueue(window.localStorage));
    } catch {
      // storage unavailable: offline queue simply will not persist.
    }

    // FR-039: register the push service worker (no-op if the browser lacks support).
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }

    // FR-039: report whether web push can be enabled in this browser.
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushState('unsupported');
    } else if (Notification.permission === 'granted') {
      setPushState('on');
    } else if (Notification.permission === 'denied') {
      setPushState('denied');
    } else {
      setPushState('off');
    }
  }, []);

  async function enablePush() {
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushState('denied');
        return;
      }
      const vapid = process.env['NEXT_PUBLIC_VAPID_PUBLIC_KEY'] ?? '';
      if (vapid === '') {
        // No VAPID key configured: be honest rather than pretend it is on.
        setPushState('unsupported');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid).buffer as ArrayBuffer,
      });
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          audience: 'staff_station',
          subscription,
          ...(pushStation !== '' ? { stationId: pushStation } : {}),
        }),
      });
      setPushStationId(pushStation === '' ? null : pushStation);
      setPushState('on');
    } catch {
      setPushState('denied');
    }
  }

  /**
   * Alert sound for a new order (FR-039).
   *
   * A single quiet 880Hz sine was easy to miss in a busy kitchen, so this is a
   * two-note chime repeated twice at a higher gain - clearly audible over room noise
   * without being a klaxon. A phone that supports it also vibrates.
   */
  const chime = useCallback(() => {
    if (!soundOn) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      // Two chimes, each a rising pair (880 -> 1320), ~1.4s total.
      const notes = [880, 1320, 880, 1320];
      notes.forEach((frequency, index) => {
        const start = now + index * 0.28;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      });
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate([200, 100, 200]);
        } catch {
          // Vibration is best-effort.
        }
      }
      // Close the context once the whole chime has played.
      setTimeout(() => void ctx.close().catch(() => undefined), 1600);
    } catch {
      // Audio failures must never break the board.
    }
  }, [soundOn]);

  const applyPayload = useCallback(
    (next: BoardPayload) => {
      const arrived = next.orders.filter((order) => !seenRef.current.has(order.id));
      if (arrived.length > 0) {
        setNewIds((prev) => {
          const merged = new Set(prev);
          for (const order of arrived) merged.add(order.id);
          return merged;
        });
        for (const order of arrived) seenRef.current.add(order.id);
        chime();
      }
      // Drop from "new" any order that has left the board (served) so the set stays small.
      const present = new Set(next.orders.map((order) => order.id));
      setNewIds((prev) => {
        const filtered = new Set([...prev].filter((id) => present.has(id)));
        return filtered.size === prev.size ? prev : filtered;
      });
      setData(next);
      setLastSync(new Date().toLocaleTimeString());
    },
    [chime],
  );

  // Poll loop. Pauses while offline; resumes and re-polls on `online`.
  useEffect(() => {
    let cancelled = false;

    async function poll() {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setOnline(false);
        return;
      }
      try {
        const res = await fetch('/console/orders/board', { cache: 'no-store' });
        if (res.ok) {
          const next = (await res.json()) as BoardPayload;
          if (!cancelled) applyPayload(next);
          setOnline(true);
        }
      } catch {
        if (!cancelled) setOnline(false);
      }
    }

    const timer = window.setInterval(poll, POLL_MS);

    const onOnline = () => {
      setOnline(true);
      void poll();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    /*
     * FR-038: prefer a Realtime subscription so a change refreshes immediately, with the
     * poll above as the safety net. The subscription only *triggers a re-poll* rather
     * than trusting the pushed row, so the board always reads the authoritative server
     * state (and a dropped event cannot leave a stale ticket on screen).
     */
    let unsubscribe: (() => void) | null = null;
    const client = getBrowserClient();
    if (client) {
      try {
        const channel = client
          .channel('staff-orders-board')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
            void poll();
          })
          .subscribe();
        unsubscribe = () => {
          void client.removeChannel(channel);
        };
      } catch {
        // Realtime unavailable: polling continues to be authoritative.
      }
    }

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (unsubscribe) unsubscribe();
    };
  }, [applyPayload]);

  const toggleSound = () => {
    setSoundOn((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(SOUND_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      if (next) {
        // A silent chime primes the audio context within the click gesture.
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            void ctx.close().catch(() => undefined);
          }
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  /*
   * FR-065: replay queued actions in order when connectivity is back. Each action is
   * sent once; when the server rejects it (e.g. another staff member moved the order
   * first) the entry is removed and a visible report is shown — the server's answer
   * wins. Applied once: a successful replay removes the entry, so it cannot be sent
   * twice, and the server state machine refuses any duplicate anyway.
   */
  const replayingRef = useRef(false);
  const replay = useCallback(async () => {
    if (replayingRef.current) return;
    replayingRef.current = true;
    try {
      // Re-read to include anything the user queued while the handler was waiting.
      let remaining = pendingEntries(readQueue(window.localStorage));
      const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
      while (remaining.length > 0 && !isOffline()) {
        const entry = remaining[0]!;
        try {
          const res = await fetch('/api/board/replay', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(toActionPayload(entry)),
          });
          if (res.status === 401 || res.status === 403 || res.status >= 500) {
            // Auth expired or server trouble: not the action's fault, so keep it
            // queued and try again on the next reconnect instead of dropping it.
            break;
          }
          const result = (await res.json()) as { status?: string; message?: string | null };
          if (res.ok && result.status !== 'error') {
            // Applied once: drop it from the stored queue.
            const current = readQueue(window.localStorage);
            const next = removeById(current, entry.id);
            writeQueue(window.localStorage, next);
            setQueue(next);
          } else {
            // Server rejected: resolve in favour of the server and report it.
            const message = result.message ?? 'The action could not be applied.';
            const current = readQueue(window.localStorage);
            const next = removeById(current, entry.id);
            writeQueue(window.localStorage, next);
            setQueue(next);
            setReports((prev) => [...prev, rejectionReport({ ...entry, rejectedMessage: message })]);
          }
        } catch {
          // Network dropped again mid-replay: stop and try on the next reconnect.
          break;
        }
        remaining = pendingEntries(readQueue(window.localStorage));
      }
    } finally {
      replayingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const onOnline = () => {
      void replay();
      // The board's own poll loop also re-fetches on `online`.
    };
    window.addEventListener('online', onOnline);
    if (typeof navigator === 'undefined' || navigator.onLine !== false) void replay();
    return () => window.removeEventListener('online', onOnline);
  }, [replay]);

  /*
   * Intercept board action form submissions while offline and queue them instead of
   * letting the action fail. Uses a capture-phase listener so it runs before React's
   * form action starts. Only order actions are queued (a form carrying `orderId`).
   */
  const onBeforeSubmit = useCallback(
    (event: FormEvent<HTMLDivElement>) => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) return;
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const orderId = (form.elements.namedItem('orderId') as HTMLInputElement | null)?.value ?? '';
      const action = (form.elements.namedItem('action') as HTMLInputElement | null)?.value ?? '';
      if (orderId === '' || action === '') return; // not an order action (e.g. close session)

      event.preventDefault();
      const reasonId = (form.elements.namedItem('reasonId') as HTMLSelectElement | null)?.value;
      const reasonText = (form.elements.namedItem('reasonText') as HTMLTextAreaElement | null)?.value;
      const refund = (form.elements.namedItem('refundDecision') as HTMLInputElement | null)?.value;
      const matched = data.orders.find((order) => order.id === orderId);
      const reference = matched ? matched.reference : orderId.slice(0, 8);

      const entry: QueuedAction = {
        id: newQueueId(),
        orderId,
        reference,
        action: action as QueuedActionName,
        queuedAt: Date.now(),
        ...(reasonId !== undefined && reasonId !== '' ? { reasonId } : {}),
        ...(reasonText !== undefined && reasonText !== '' ? { reasonText } : {}),
        ...(refund !== undefined && refund !== '' ? { refundDecision: refund } : {}),
      };
      setQueue((prev) => {
        const next = enqueue(prev, entry);
        // Write immediately too: a state update alone may not flush before navigation.
        try {
          writeQueue(window.localStorage, next);
        } catch {
          // ignore
        }
        return next;
      });
    },
    [data.orders],
  );

  return (
    <div style={{ display: 'grid', gap: '1rem' }} onSubmitCapture={onBeforeSubmit}>
      {(queue.length > 0 || reports.length > 0) && (
        <div
          role="status"
          style={{
            padding: '0.5rem 0.75rem',
            borderRadius: 8,
            border: '1px solid var(--color-warning-border)',
            background: 'var(--color-warning-bg)',
            fontSize: '0.8125rem',
            color: 'var(--color-warning)',
            display: 'grid',
            gap: '0.25rem',
          }}
        >
          {queue.length > 0 && (
            <span>{queue.length} action{queue.length === 1 ? '' : 's'} queued - will be sent when back online.</span>
          )}
          {reports.map((report, index) => (
            <span key={`${report}-${index}`}>{report}</span>
          ))}
        </div>
      )}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexWrap: 'wrap',
          padding: '0.5rem 0.75rem',
          borderRadius: 8,
          border: `1px solid ${online ? 'var(--color-success-border)' : 'var(--color-warning-border)'}`,
          background: online ? 'var(--color-success-bg)' : 'var(--color-warning-bg)',
          fontSize: '0.8125rem',
          color: online ? 'var(--color-success)' : 'var(--color-warning)',
        }}
      >
        <span role="status" aria-live="polite">
          {online ? 'Live' : 'Offline - reconnecting...'}
          {lastSync !== null ? ` · updated ${lastSync}` : ' · waiting for the first refresh'}
          {newIds.size > 0 ? ` · ${newIds.size} new` : ''}
        </span>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundOn}
          style={{
            padding: '0.25rem 0.6rem',
            borderRadius: 5,
            border: '1px solid var(--color-border-strong)',
            background: soundOn ? 'var(--color-accent)' : '#ffffff',
            color: soundOn ? '#ffffff' : 'var(--color-text)',
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {soundOn ? 'Sound on' : 'Sound off'}
        </button>
        <span style={{ fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
          {pushState === 'off' && (
            <>
              {data.stations.length > 0 && (
                <label htmlFor="push-station" style={{ fontSize: '0.75rem' }}>
                  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                    Alerts for station
                  </span>
                  <select
                    id="push-station"
                    value={pushStation}
                    onChange={(event) => setPushStation(event.target.value)}
                    aria-label="Station to alert this device for"
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.25rem 0.4rem',
                      borderRadius: 5,
                      border: '1px solid var(--color-border-strong)',
                      background: '#ffffff',
                      color: 'var(--color-text)',
                    }}
                  >
                    <option value="">All stations</option>
                    {data.stations.map((station) => (
                      <option key={station.id} value={station.id}>
                        {station.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => void enablePush()}
                style={{
                  padding: '0.25rem 0.6rem',
                  borderRadius: 5,
                  border: '1px solid var(--color-border-strong)',
                  background: '#ffffff',
                  color: 'var(--color-text)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Enable phone alerts
              </button>
            </>
          )}
          {pushState === 'on' && (
            <span>
              Phone alerts on
              {pushStationId !== null
                ? ` (${data.stations.find((station) => station.id === pushStationId)?.name ?? 'station'})`
                : ' (all stations)'}
            </span>
          )}
          {pushState === 'denied' && 'Phone alerts blocked in this browser'}
          {pushState === 'unsupported' && 'Phone alerts not available on this browser'}
        </span>
      </div>

      <OrderBoard
        orders={data.orders}
        sessions={data.sessions}
        staffing={data.staffing}
        can={can}
        scopeHint={scopeHint ?? null}
        newIds={newIds}
      />
    </div>
  );
}
