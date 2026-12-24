'use client';

/**
 * Customer order status page (FR-063).
 *
 * Polls a lightweight status endpoint every few seconds so a change made by staff
 * (e.g. the order moving to "ready") appears without the guest refreshing. Polling
 * stops once the order reaches a terminal state (served / completed / rejected /
 * cancelled) so an idle tab on a table is not a forever-open request.
 *
 * FR-064: it also offers an opt-in web push "order ready" notification and, when the
 * browser does not support it (e.g. iOS Safari not installed to the home screen),
 * says so plainly while keeping this page the source of truth.
 */

import { useEffect, useRef, useState } from 'react';
import {
  isStepComplete,
  presentFulfilment,
  presentPayment,
  stepIndexFor,
} from '@/lib/order-status';
import type { PublicOrderStatus } from '@/lib/order-status-loader';
import {
  GUEST_HISTORY_KEY,
  addGuestOrder,
  parseGuestHistory,
} from '@/lib/guest-history';

const POLL_MS = 4000;

export function StatusView({ initial }: { initial: PublicOrderStatus }) {
  const [order, setOrder] = useState<PublicOrderStatus>(initial);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const terminalRef = useRef(false);

  const presentation = presentFulfilment(order.fulfilmentStatus);
  const step = stepIndexFor(order.fulfilmentStatus);

  useEffect(() => {
    terminalRef.current = presentation.terminal;
  }, [presentation.terminal]);

  /*
   * Per-device guest history (2026-12-24): remember this order's status token in the
   * browser on the device the guest is using, so "Your orders" can reopen it. Entries
   * expire after 6 hours, and a guest can clear them - the rules live in
   * lib/guest-history.ts.
   */
  useEffect(() => {
    try {
      const existing = parseGuestHistory(window.localStorage.getItem(GUEST_HISTORY_KEY));
      const next = addGuestOrder(existing, {
        statusToken: order.statusToken,
        businessSlug: order.businessSlug,
        businessName: order.businessName,
        reference: order.reference,
        placedAt: order.createdAt,
      });
      window.localStorage.setItem(GUEST_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Storage blocked or full: the status page still works, history is just not kept.
    }
  }, [order.statusToken, order.businessSlug, order.businessName, order.reference, order.createdAt]);

  useEffect(() => {
    if (presentation.terminal) return;

    let cancelled = false;

    async function poll() {
      if (cancelled || terminalRef.current) return;
      try {
        const res = await fetch(
          `/${order.businessSlug}/order/${order.statusToken}/status`,
          { headers: { accept: 'application/json' }, cache: 'no-store' },
        );
        if (res.ok) {
          const next = (await res.json()) as Partial<PublicOrderStatus>;
          if (!cancelled && next.fulfilmentStatus !== undefined) {
            setOrder((previous) => ({ ...previous, ...next }));
            setUpdatedAt(new Date().toLocaleTimeString());
          }
        }
      } catch {
        // Network blip: keep showing the last known state. The next tick retries.
      }
    }

    const timer = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [order.businessSlug, order.statusToken, presentation.terminal]);

  return (
    <main
      style={{
        minHeight: '100svh',
        background: '#f8f3eb',
        color: '#1e160c',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        display: 'grid',
        justifyItems: 'center',
        padding: '2rem 1.25rem',
      }}
    >
      <div style={{ width: '100%', maxWidth: '30rem', display: 'grid', gap: '1rem' }}>
        <header style={{ display: 'grid', gap: '0.25rem' }}>
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 700,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: '#8a7a62',
            }}
          >
            {order.businessName}
          </span>
          <h1 style={{ margin: 0, fontSize: '1.5rem', lineHeight: 1.2 }}>
            {presentation.label}
          </h1>
          <p style={{ margin: 0, fontSize: '0.9375rem', color: '#5c503d' }}>
            {presentation.detail}
          </p>
        </header>

        <section
          aria-label="Order status"
          style={{
            background: '#ffffff',
            border: '1px solid #e9e0d2',
            borderRadius: 14,
            padding: '1.25rem',
            display: 'grid',
            gap: '1rem',
          }}
        >
          {step >= 0 && (
            <ol
              aria-label="Progress"
              style={{
                margin: 0,
                padding: 0,
                listStyle: 'none',
                display: 'grid',
                gap: '0.5rem',
              }}
            >
              {['Received', 'Accepted', 'Preparing', 'Ready', 'Served'].map((label, index) => {
                /*
                 * A finished order shows a tick on every step, including the last one.
                 * `done` alone is index < step, so when the order is served the final step
                 * is `current` and drew the number 5 instead of a tick - the one step that
                 * is finished looked unfinished.
                 */
                const done = isStepComplete(index, step);
                const current = index === step && !done;
                return (
                  <li
                    key={label}
                    aria-current={current ? 'step' : undefined}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.625rem',
                      fontSize: '0.9375rem',
                      fontWeight: current ? 700 : 400,
                      color: done || current ? '#1e160c' : '#8a7a62',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: '1.25rem',
                        height: '1.25rem',
                        borderRadius: '50%',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        background: done || current ? '#2f7d4f' : '#efe7d9',
                        color: done || current ? '#ffffff' : '#8a7a62',
                        flexShrink: 0,
                      }}
                    >
                      {done ? '✓' : index + 1}
                    </span>
                    {label}
                  </li>
                );
              })}
            </ol>
          )}

          <dl
            style={{
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'auto 1fr',
              gap: '0.375rem 0.75rem',
              fontSize: '0.875rem',
              borderTop: '1px solid #f1e9db',
              paddingTop: '0.875rem',
            }}
          >
            <dt style={{ color: '#8a7a62' }}>Reference</dt>
            <dd style={{ margin: 0, fontWeight: 700, fontFamily: 'ui-monospace, monospace' }}>
              {order.reference}
            </dd>
            <dt style={{ color: '#8a7a62' }}>Payment</dt>
            <dd style={{ margin: 0 }}>{presentPayment(order.paymentStatus)}</dd>
            <dt style={{ color: '#8a7a62' }}>Total</dt>
            <dd style={{ margin: 0, fontWeight: 700 }}>{order.totalFormatted}</dd>
          </dl>

          {order.summary.length > 0 && (
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.125rem',
                fontSize: '0.8125rem',
                color: '#5c503d',
              }}
            >
              {order.summary.map((line, index) => (
                <li key={`${line}-${index}`}>{line}</li>
              ))}
            </ul>
          )}
        </section>

        {/*
          Let the guest carry on: back to the same venue menu to add more. The bill is kept
          per QR token in sessionStorage, so returning to the same /t/<token> URL keeps the
          order open and a new order can be added to it. The table is carried back too, so
          the guest does not have to pick it again.
        */}
        {order.venueQrToken !== null && (
          <a
            href={`/${order.businessSlug}/t/${order.venueQrToken}${order.tableId !== null ? `?table=${order.tableId}` : ''}`}
            style={{
              display: 'block',
              padding: '0.8125rem 1rem',
              borderRadius: 10,
              background: '#2f7d4f',
              color: '#ffffff',
              textAlign: 'center',
              textDecoration: 'none',
              fontSize: '0.9375rem',
              fontWeight: 700,
            }}
          >
            {presentation.terminal ? 'Order something else' : 'Order more'}
          </a>
        )}

        <p style={{ margin: 0, fontSize: '0.75rem', color: '#8a7a62', textAlign: 'center' }}>
          This page updates on its own{updatedAt !== null ? ` (last checked ${updatedAt})` : ''}.
          You can leave it open.
        </p>

        <AccountPrompt statusToken={order.statusToken} />

        <PushOptIn statusToken={order.statusToken} />
      </div>
    </main>
  );
}

/**
 * FR-064: best-effort "order ready" push, with an honest unsupported message.
 *
 * If the browser does not support push or the permission was denied, we say so and
 * remind the guest this page is authoritative. We never promise a notification the
 * platform cannot deliver.
 */
function PushOptIn({ statusToken }: { statusToken: string }) {
  const [state, setState] = useState<'unknown' | 'unsupported' | 'available' | 'enabled' | 'denied'>(
    'unknown',
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setState('unsupported');
      return;
    }
    if (Notification.permission === 'granted') setState('enabled');
    else if (Notification.permission === 'denied') setState('denied');
    else setState('available');
  }, []);

  async function enable() {
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState('denied');
        return;
      }
      // Without a VAPID key the platform cannot subscribe to push; keep this honest.
      const vapid = process.env['NEXT_PUBLIC_VAPID_PUBLIC_KEY'] ?? '';
      if (vapid === '') {
        setState('unsupported');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const converted = urlBase64ToUint8Array(vapid);
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: converted.buffer as ArrayBuffer,
      });
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ audience: 'customer_ready', statusToken, subscription }),
      });
      setState('enabled');
    } catch {
      setState('denied');
    }
  }

  if (state === 'unknown') return null;

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e9e0d2',
        borderRadius: 14,
        padding: '0.875rem 1rem',
        fontSize: '0.8125rem',
        color: '#5c503d',
        display: 'grid',
        gap: '0.5rem',
      }}
    >
      {state === 'available' && (
        <>
          <p style={{ margin: 0 }}>Tell me when my order is ready.</p>
          <button
            type="button"
            onClick={() => void enable()}
            style={{
              justifySelf: 'start',
              padding: '0.5rem 0.875rem',
              background: '#1e160c',
              color: '#ffffff',
              border: 'none',
              borderRadius: 8,
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Enable notifications
          </button>
        </>
      )}
      {state === 'enabled' && <p style={{ margin: 0 }}>Notifications are on for this order.</p>}
      {state === 'denied' && (
        <p style={{ margin: 0 }}>
          Notifications are blocked in this browser. Keep this page open to watch your order.
        </p>
      )}
      {state === 'unsupported' && (
        <p style={{ margin: 0 }}>
          Notifications are not available on this browser (on iPhone, add this page to your
          home screen first). This page is still the live status — keep it open.
        </p>
      )}
    </div>
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) output[i] = rawData.charCodeAt(i);
  return output;
}

/**
 * Soft prompt to create a customer account (2026-12-24).
 *
 * A guest may always order without an account. This offers one only as a convenience:
 * keep the order in your history and save your details. The link carries this order's
 * status token, so signing up attaches the order to the new account (AC-3).
 *
 * Nothing here is required, and it is not shown until the payment is settled, so it
 * never stands between a guest and their food.
 */
function AccountPrompt({ statusToken }: { statusToken: string }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div
      style={{
        background: '#fffdf9',
        border: '1px solid #e9e0d2',
        borderRadius: 14,
        padding: '0.875rem 1rem',
        fontSize: '0.8125rem',
        color: '#5c503d',
        display: 'grid',
        gap: '0.5rem',
      }}
    >
      <p style={{ margin: 0 }}>
        Keep this order and your details so checkout is quicker next time.
      </p>
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <a
          href={`/account/signup?order=${encodeURIComponent(statusToken)}`}
          style={{
            display: 'inline-block',
            padding: '0.5rem 0.875rem',
            background: '#1f6f4a',
            color: '#ffffff',
            borderRadius: 8,
            fontSize: '0.8125rem',
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          Create an account
        </a>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            fontFamily: 'inherit',
            fontSize: '0.8125rem',
            color: '#8a7a62',
            textDecoration: 'underline',
            cursor: 'pointer',
          }}
        >
          Not now
        </button>
      </div>
      <p style={{ margin: 0, fontSize: '0.75rem', color: '#8a7a62' }}>
        You do not need an account to order. Without one, this order stays on this device only.{' '}
        <a href="/account/guest-orders" style={{ color: '#1f6f4a', fontWeight: 600 }}>
          See orders on this device
        </a>
      </p>
    </div>
  );
}
