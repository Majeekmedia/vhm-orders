/**
 * Offline staff action queue (FR-065).
 *
 * FR-065: "The staff app retries queued actions when connectivity returns, preserving
 * order and resolving conflicts in favour of the server with a visible message."
 * Acceptance: "Given a waiter who accepts an order offline, when connectivity returns,
 * the acceptance is applied once and any rejected action is reported."
 *
 * ## Why this is pure and storage-agnostic
 *
 * The queue lives in the browser (localStorage) so an offline action survives a page
 * reload. But the ordering/dedup rules are pure functions here, so they are unit-tested
 * without a browser. "Applied once" is guaranteed by the server's state machine (a
 * transition from accepted to accepted is refused) plus a per-item idempotency id here
 * so the same queued item is never sent twice by the replay loop.
 */

export type QueuedActionName =
  | 'accept'
  | 'reject'
  | 'prepare'
  | 'ready'
  | 'serve'
  | 'complete'
  | 'cancel'
  | 'record_cash';

export interface QueuedAction {
  /** Stable id used to avoid sending the same entry twice. */
  readonly id: string;
  readonly orderId: string;
  readonly reference: string;
  readonly action: QueuedActionName;
  readonly reasonId?: string;
  readonly reasonText?: string;
  readonly refundDecision?: string;
  /** When it was queued (epoch ms) — used to display, not to order. */
  readonly queuedAt: number;
  /** Set when the server rejected it, so the UI can report it once. */
  readonly rejectedMessage?: string;
}

export const QUEUE_STORAGE_KEY = 'vhm_offline_actions_v1';

/** Minimal storage shape so tests pass an in-memory object. */
export interface QueueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ACTION_LABELS: Record<QueuedActionName, string> = {
  accept: 'Accept',
  reject: 'Reject',
  prepare: 'Start preparing',
  ready: 'Mark ready',
  serve: 'Served',
  complete: 'Complete',
  cancel: 'Cancel',
  record_cash: 'Record cash',
};

export function actionLabel(action: QueuedActionName): string {
  return ACTION_LABELS[action] ?? action;
}

/** Read and parse the queue defensively. A corrupt value is treated as empty. */
export function readQueue(storage: QueueStorage | null): QueuedAction[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(QUEUE_STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is QueuedAction =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as QueuedAction).id === 'string' &&
        typeof (entry as QueuedAction).orderId === 'string' &&
        typeof (entry as QueuedAction).action === 'string',
    );
  } catch {
    return [];
  }
}

export function writeQueue(storage: QueueStorage | null, queue: readonly QueuedAction[]): void {
  if (!storage) return;
  try {
    storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // storage full or blocked: the queue simply does not persist.
  }
}

/** Add an action to the tail (preserving order). */
export function enqueue(
  queue: readonly QueuedAction[],
  entry: Omit<QueuedAction, 'queuedAt'> & { queuedAt?: number },
): QueuedAction[] {
  return [...queue, { ...entry, queuedAt: entry.queuedAt ?? Date.now() }];
}

/**
 * Remove the head entry (the one just replayed) by id.
 *
 * Removes by id rather than `shift()` so a concurrent enqueue cannot make the replay
 * loop drop the wrong action.
 */
export function removeById(queue: readonly QueuedAction[], id: string): QueuedAction[] {
  return queue.filter((entry) => entry.id !== id);
}

/** Mark an entry rejected with the server's message, keeping it for the report. */
export function markRejected(
  queue: readonly QueuedAction[],
  id: string,
  message: string,
): QueuedAction[] {
  return queue.map((entry) => (entry.id === id ? { ...entry, rejectedMessage: message } : entry));
}

/** The entries that still need to be sent, in order. */
export function pendingEntries(queue: readonly QueuedAction[]): QueuedAction[] {
  return queue.filter((entry) => entry.rejectedMessage === undefined);
}

/** A short banner line for a rejected queued action. */
export function rejectionReport(entry: QueuedAction): string {
  return `${entry.reference}: ${actionLabel(entry.action)} was rejected — ${entry.rejectedMessage ?? 'not allowed'}`;
}

/**
 * Build a JSON body to POST to the replay endpoint for one queued action.
 *
 * Only the fields the server action accepts; the client sends *what it wants to do*,
 * never a status, so the server state machine still decides whether it is legal.
 */
export function toActionPayload(entry: QueuedAction): Record<string, string> {
  const payload: Record<string, string> = { orderId: entry.orderId, action: entry.action };
  if (entry.reasonId !== undefined && entry.reasonId !== '') payload['reasonId'] = entry.reasonId;
  if (entry.reasonText !== undefined && entry.reasonText !== '') payload['reasonText'] = entry.reasonText;
  if (entry.refundDecision !== undefined && entry.refundDecision !== '') {
    payload['refundDecision'] = entry.refundDecision;
  }
  return payload;
}

/** A stable, unique id for a new queued entry (time + random). */
export function newQueueId(): string {
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
