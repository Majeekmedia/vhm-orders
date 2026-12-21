/**
 * Web Push sender (FR-039 staff station alerts, FR-064 customer "order ready").
 *
 * ## Best effort, never load-bearing
 *
 * FR-064: the status page and the polling board are authoritative. Sending a push is a
 * background courtesy — a missing VAPID key, a slow push service or an expired
 * subscription must never delay or fail the action that triggered it. Every send is
 * wrapped so a failure is recorded on the subscription row and swallowed.
 *
 * ## Why sending happens *after* the response
 *
 * A push service is a third party over the network. Awaiting it inside the board action
 * would make "Accept" wait on Google's infrastructure. `schedulePush` uses Next's
 * `after()` so the notification goes out once the response has been sent; outside a
 * request scope (a script or a direct test call) it runs detached instead.
 *
 * ## Who gets notified, and why a station id
 *
 * A staff subscription is either pinned to one station (`station_id` set) or business-wide
 * (`station_id` null). An accepted order may carry tickets for several stations, so the
 * filter is `stationMatches` (pure, unit-tested): pinned rows receive only their station's
 * tickets, broad rows receive all of them.
 */

import { sendNotification } from 'web-push';
import { after } from 'next/server';
import { getServiceClient } from './supabase';
import { tenantPathUrl } from './tenant';
import {
  customerReadyPayload,
  describeSendError,
  pushConfig,
  sendErrorStatus,
  shouldRemoveSubscription,
  staffTicketPayload,
  stationMatches,
  type PushConfig,
  type PushNotificationPayload,
  type PushTarget,
} from './push';

/** Sends one notification. Replaced in tests so no real network call is made. */
export type PushTransport = (
  target: PushTarget,
  payload: PushNotificationPayload,
  config: PushConfig,
) => Promise<void>;

/** The real transport: an HTTP POST to the subscription's push endpoint via VAPID. */
const defaultTransport: PushTransport = async (target, payload, config) => {
  await sendNotification(
    { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
    JSON.stringify(payload),
    {
      vapidDetails: {
        subject: config.subject,
        publicKey: config.publicKey,
        privateKey: config.privateKey,
      },
      TTL: 300,
      urgency: 'high',
      timeout: 5000,
    },
  );
};

export interface SendOptions {
  /** Override the transport (tests) or pass `null` as `config` to force "not configured". */
  readonly transport?: PushTransport;
  readonly config?: PushConfig | null;
}

/**
 * Run a push task after the current response has been sent.
 *
 * Falls back to a detached call when there is no Next.js request scope (a script, or a
 * test that calls the sender directly). The task's own rejection is logged and swallowed
 * so an exception in a notification can never surface as a failed user action.
 */
export function schedulePush(task: () => Promise<unknown>): void {
  const run = () => {
    void task().catch((error: unknown) => {
      console.error('[push] task failed', {
        reason: error instanceof Error ? error.name : 'unknown',
      });
    });
  };
  try {
    after(run);
  } catch {
    run();
  }
}

interface StaffSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  station_id: string | null;
}

interface TicketRow {
  station_id: string | null;
  station_name: string;
}

interface CustomerSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Send to a set of targets and record the outcome on each subscription row. */
async function dispatch(
  supabase: ReturnType<typeof getServiceClient>,
  targets: PushTarget[],
  payloadFor: (target: PushTarget) => PushNotificationPayload,
  config: PushConfig,
  transport: PushTransport,
): Promise<number> {
  if (targets.length === 0) return 0;
  let delivered = 0;
  await Promise.all(
    targets.map(async (target) => {
      const now = new Date().toISOString();
      try {
        await transport(target, payloadFor(target), config);
        delivered += 1;
        await supabase
          .from('push_subscriptions')
          .update({ last_attempt_at: now, last_success_at: now, last_error: null })
          .eq('id', target.id);
      } catch (error) {
        const status = sendErrorStatus(error);
        if (shouldRemoveSubscription(status)) {
          // 404/410: the browser dropped this subscription. It can never succeed again.
          await supabase.from('push_subscriptions').delete().eq('id', target.id);
        } else {
          await supabase
            .from('push_subscriptions')
            .update({ last_attempt_at: now, last_error: describeSendError(error) })
            .eq('id', target.id);
        }
      }
    }),
  );
  return delivered;
}

/**
 * FR-039: notify devices subscribed to a station when an order is accepted.
 *
 * Called after `advanceOrderAction` moves an order to `accepted`. Returns the number of
 * devices a notification was successfully handed to (0 when push is not configured or
 * nobody is subscribed — both are fine, the board remains the source of truth).
 */
export async function notifyStaffOfAcceptedOrder(
  orderId: string,
  businessId: string,
  options: SendOptions = {},
): Promise<number> {
  const config = options.config !== undefined ? options.config : pushConfig();
  if (!config) return 0;
  const transport = options.transport ?? defaultTransport;
  const supabase = getServiceClient();

  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, service_points ( label )')
    .eq('id', orderId)
    .eq('business_id', businessId)
    .maybeSingle<{
      id: string;
      reference: string;
      service_points: { label: string } | null;
    }>();
  if (!order) return 0;

  const { data: tickets } = await supabase
    .from('order_tickets')
    .select('station_id, station_name')
    .eq('order_id', order.id)
    .eq('business_id', businessId)
    .returns<TicketRow[]>();
  const ticketRows = tickets ?? [];
  const ticketStationIds = [
    ...new Set(
      ticketRows
        .map((ticket) => ticket.station_id)
        .filter((id): id is string => typeof id === 'string' && id !== ''),
    ),
  ];
  const stationNameById = new Map<string, string>();
  for (const ticket of ticketRows) {
    if (ticket.station_id) stationNameById.set(ticket.station_id, ticket.station_name);
  }

  const { data: subscriptions } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, station_id')
    .eq('business_id', businessId)
    .eq('audience', 'staff_station')
    .returns<StaffSubscriptionRow[]>();

  const targets: PushTarget[] = (subscriptions ?? [])
    .filter((row) => stationMatches(row.station_id, ticketStationIds))
    .map((row) => ({ id: row.id, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth }));

  // A device pinned to a station is told which station; a broad device gets the generic line.
  const stationIdBySubscription = new Map<string, string | null>();
  for (const row of subscriptions ?? []) {
    if (stationMatches(row.station_id, ticketStationIds)) {
      stationIdBySubscription.set(row.id, row.station_id);
    }
  }

  return dispatch(
    supabase,
    targets,
    (target) => {
      const stationId = stationIdBySubscription.get(target.id) ?? null;
      return staffTicketPayload({
        reference: order.reference,
        stationLabel: stationId ? (stationNameById.get(stationId) ?? '') : '',
        tableLabel: order.service_points?.label ?? null,
      });
    },
    config,
    transport,
  );
}

/**
 * FR-064: notify a guest's subscribed browser when their order is ready.
 *
 * The status URL is the canonical tenant path
 * (`https://<base>/<slug>/order/<statusToken>`), which is what the customer already has
 * open. Returns the number of devices a notification was successfully handed to.
 */
export async function notifyCustomerOrderReady(
  orderId: string,
  businessId: string,
  options: SendOptions = {},
): Promise<number> {
  const config = options.config !== undefined ? options.config : pushConfig();
  if (!config) return 0;
  const transport = options.transport ?? defaultTransport;
  const supabase = getServiceClient();

  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, status_token, business_id, businesses ( slug )')
    .eq('id', orderId)
    .eq('business_id', businessId)
    .maybeSingle<{
      id: string;
      reference: string;
      status_token: string | null;
      business_id: string;
      businesses: { slug: string } | null;
    }>();
  if (!order || !order.status_token) return 0;

  const slug = order.businesses?.slug;
  if (!slug) return 0;

  const baseDomain = process.env['PLATFORM_BASE_DOMAIN'] ?? 'order.vhm.ng';
  const statusUrl = tenantPathUrl(slug, baseDomain, `/order/${order.status_token}`);

  const { data: subscriptions } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('order_id', order.id)
    .eq('audience', 'customer_ready')
    .returns<CustomerSubscriptionRow[]>();

  const targets: PushTarget[] = (subscriptions ?? []).map((row) => ({
    id: row.id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
  }));

  const payload = customerReadyPayload({ reference: order.reference, statusUrl });
  return dispatch(supabase, targets, () => payload, config, transport);
}
