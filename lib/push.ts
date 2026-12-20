/**
 * Web Push helpers (FR-039 staff, FR-064 customer).
 *
 * ## Delivery is best-effort, and the platform says so
 *
 * FR-064: "The platform must not depend on it: the status page is authoritative and the
 * UI must not promise notifications on unsupported browsers." So a missing VAPID key is
 * not an error to crash on — `pushConfigured()` returns false and the calling code simply
 * skips sending, leaving polling/status as the source of truth.
 *
 * ## Why there is no dependency on `web-push`
 *
 * Sending a Web Push notification is an HTTP POST to the subscription's endpoint with a
 * VAPID-authenticated header and an encrypted body. Real delivery needs a VAPID keypair
 * and an encryption implementation. This module keeps the *subscription* boundary clean
 * (validated shape, stored once per endpoint) so the send step can be wired once keys
 * exist, without changing callers.
 */

export interface PushSubscriptionFields {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/**
 * Validate a browser PushSubscription JSON (toJSON() shape) into what we store.
 *
 * Returns null for anything unusable. The endpoint must be an https URL (a Web Push
 * endpoint always is); p256dh and auth are base64url strings the browser generated.
 */
export function readPushSubscription(raw: unknown): PushSubscriptionFields | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const endpoint = typeof obj['endpoint'] === 'string' ? obj['endpoint'].trim() : '';
  const keys = (obj['keys'] as Record<string, unknown> | undefined) ?? {};
  const p256dh = typeof keys['p256dh'] === 'string' ? keys['p256dh'].trim() : '';
  const auth = typeof keys['auth'] === 'string' ? keys['auth'].trim() : '';

  if (!/^https:\/\/[^\s]+$/i.test(endpoint)) return null;
  if (p256dh === '' || auth === '') return null;

  return { endpoint, p256dh, auth };
}

/** True when the platform has the keys needed to send a push notification. */
export function pushConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? '';
  return publicKey.trim() !== '' && privateKey.trim() !== '';
}

/** Audience a subscription belongs to. */
export type PushAudience = 'staff_station' | 'customer_ready';

export function isPushAudience(value: string): value is PushAudience {
  return value === 'staff_station' || value === 'customer_ready';
}
