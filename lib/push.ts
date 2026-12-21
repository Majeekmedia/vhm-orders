/**
 * Web Push helpers (FR-039 staff, FR-064 customer).
 *
 * ## Delivery is best-effort, and the platform says so
 *
 * FR-064: "The platform must not depend on it: the status page is authoritative and the
 * UI must not promise notifications on unsupported browsers." So a missing VAPID key is
 * not an error to crash on — `pushConfig()` returns null and the calling code simply
 * skips sending, leaving polling/status as the source of truth.
 *
 * ## Pure here, I/O in `lib/push-sender.ts`
 *
 * Everything decided without touching the network — the subscription shape, who should
 * be notified for a ticket, the notification text, and whether a failure means "delete
 * this subscription" — lives here so it is unit-tested. The sender adds the database and
 * `web-push` calls around it.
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

/** The VAPID credentials the sender needs, or null when push is not configured. */
export interface PushConfig {
  readonly subject: string;
  readonly publicKey: string;
  readonly privateKey: string;
}

/** Minimal env shape: anything with string values, so pure helpers are easy to test. */
export type PushEnv = Readonly<Record<string, string | undefined>>;

/**
 * Read the VAPID configuration from the environment.
 *
 * The subject must be an `https:` URL or `mailto:` address (web-push enforces this). When
 * no explicit `VAPID_SUBJECT` is set we derive the platform's own URL from
 * `PLATFORM_BASE_DOMAIN` rather than inventing a mailbox nobody reads.
 */
export function pushConfig(source: PushEnv = process.env): PushConfig | null {
  const publicKey = (source['NEXT_PUBLIC_VAPID_PUBLIC_KEY'] ?? '').trim();
  const privateKey = (source['VAPID_PRIVATE_KEY'] ?? '').trim();
  if (publicKey === '' || privateKey === '') return null;

  const baseDomain = (source['PLATFORM_BASE_DOMAIN'] ?? 'order.vhm.ng').trim() || 'order.vhm.ng';
  const subject = (source['VAPID_SUBJECT'] ?? '').trim() || `https://${baseDomain}`;
  return { subject, publicKey, privateKey };
}

/** True when the platform has the keys needed to send a push notification. */
export function pushConfigured(source: PushEnv = process.env): boolean {
  return pushConfig(source) !== null;
}

/** Audience a subscription belongs to. */
export type PushAudience = 'staff_station' | 'customer_ready';

export function isPushAudience(value: string): value is PushAudience {
  return value === 'staff_station' || value === 'customer_ready';
}

/**
 * Which push (if any) an order transition should trigger.
 *
 * Kept pure so the wiring in the board action is unit-tested: a status that is not
 * `accepted` or `ready` must NOT notify anybody. `accepted` tells the station's
 * subscribed devices a new ticket arrived (FR-039); `ready` tells the guest their
 * order is ready (FR-064).
 */
export type PushTrigger = 'staff' | 'customer';

export function pushTriggerForStatus(status: string): PushTrigger | null {
  if (status === 'accepted') return 'staff';
  if (status === 'ready') return 'customer';
  return null;
}

/** A row we are about to notify, stripped to what the sender needs. */
export interface PushTarget {
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/**
 * Should a staff subscription for `subscriptionStationId` receive a ticket that routes
 * to any of `ticketStationIds`?
 *
 * A subscription with no station (null) means "every station in the business" — a
 * manager or a floating waiter who wants the whole board. A subscription pinned to one
 * station receives only that station's tickets. An order with no routed station at all
 * (an item with no station configured) notifies broad subscriptions only, because a
 * pinned waiter should not be woken for work that may not be theirs.
 */
export function stationMatches(
  subscriptionStationId: string | null,
  ticketStationIds: readonly string[],
): boolean {
  if (subscriptionStationId === null) return true;
  return ticketStationIds.includes(subscriptionStationId);
}

/** What the service worker will show (see `public/sw.js`). */
export interface PushNotificationPayload {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly url: string;
}

/** Default public origin for links in a notification, from the configured base domain. */
function originFor(source: PushEnv = process.env): string {
  const baseDomain = (source['PLATFORM_BASE_DOMAIN'] ?? 'order.vhm.ng').trim() || 'order.vhm.ng';
  return `https://${baseDomain}`;
}

/**
 * FR-039: the notification a staff station receives for a newly accepted order.
 *
 * `stationLabel` is the station the ticket is for; when the subscription is business-wide
 * the caller passes an empty string and we say "new order" instead of naming a station it
 * is not pinned to.
 */
export function staffTicketPayload(args: {
  readonly reference: string;
  readonly stationLabel: string;
  readonly tableLabel: string | null;
  readonly source?: PushEnv;
}): PushNotificationPayload {
  const where = args.tableLabel ? ` at ${args.tableLabel}` : '';
  const prefix = args.stationLabel ? `${args.stationLabel}: ` : '';
  return {
    title: `${prefix}New order ${args.reference}`,
    body: `Accepted and waiting${where}.`,
    tag: `ticket-${args.reference}`,
    url: `${originFor(args.source)}/console/orders`,
  };
}

/**
 * FR-064: the notification a guest receives when their order is ready.
 *
 * Deliberately one line and no prices: the status page is authoritative, and a
 * notification can be read over someone's shoulder.
 */
export function customerReadyPayload(args: {
  readonly reference: string;
  readonly statusUrl: string;
}): PushNotificationPayload {
  return {
    title: 'Your order is ready',
    body: `${args.reference} is ready. Open your order page for details.`,
    tag: `ready-${args.reference}`,
    url: args.statusUrl,
  };
}

/**
 * Should a subscription be deleted after a failed send?
 *
 * A push service answers 404 (unknown subscription) or 410 (Gone) when the browser has
 * unsubscribed or the subscription expired. That row will never work again, so keeping it
 * only means retrying a dead endpoint forever. Everything else (429 rate limit, 5xx, a
 * network error, a malformed request) may work next time and is kept.
 */
export function shouldRemoveSubscription(statusCode: number | null): boolean {
  return statusCode === 404 || statusCode === 410;
}

/**
 * A short, value-free code for the delivery error to store in `last_error`.
 *
 * Never store the error message itself: it can echo the endpoint URL (which is a
 * capability) and is not useful for an operator beyond the kind of failure.
 */
export function describeSendError(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const statusCode = (error as { statusCode?: unknown }).statusCode;
    if (typeof statusCode === 'number') return `http_${statusCode}`;
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim() !== '') return code.trim().slice(0, 40);
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && name !== '') return name.slice(0, 40);
  }
  return 'unknown';
}

/** The HTTP status carried by a web-push `WebPushError`, or null for another error. */
export function sendErrorStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null) {
    const statusCode = (error as { statusCode?: unknown }).statusCode;
    if (typeof statusCode === 'number' && Number.isFinite(statusCode)) return statusCode;
  }
  return null;
}
