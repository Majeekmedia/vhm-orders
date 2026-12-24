/**
 * Customer order status presentation (FR-063).
 *
 * A reference-based status page shows live order status without an account and updates
 * without manual refresh. This module is pure so every label and tone is unit-tested;
 * the loader and the client polling component are thin around it.
 */

export type FulfilmentStatus =
  | 'new'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export interface StatusPresentation {
  /** Customer-facing label. Never leaks internal staff wording like "new". */
  readonly label: string;
  /** Short sentence a guest can act on. */
  readonly detail: string;
  /** A tone the UI maps to colour: neutral, progress, success, or stop. */
  readonly tone: 'neutral' | 'progress' | 'success' | 'stop';
  /** True when the order is finished — polling can stop. */
  readonly terminal: boolean;
}

/**
 * Map a fulfilment status to what the customer sees.
 *
 * Deliberately worded for a guest, not staff: "Being prepared" rather than "preparing",
 * "Ready to collect" rather than "ready". The payment track is shown separately by the
 * page because a cash order is served before it is paid.
 */
export function presentFulfilment(status: FulfilmentStatus | string): StatusPresentation {
  switch (status) {
    case 'new':
      return {
        label: 'Order received',
        detail: 'The kitchen has your order. It will be accepted shortly.',
        tone: 'neutral',
        terminal: false,
      };
    case 'accepted':
      return {
        label: 'Accepted',
        detail: 'The kitchen has accepted your order.',
        tone: 'progress',
        terminal: false,
      };
    case 'preparing':
      return {
        label: 'Being prepared',
        detail: 'Your order is being made now.',
        tone: 'progress',
        terminal: false,
      };
    case 'ready':
      return {
        label: 'Ready',
        detail: 'Your order is ready. A member of staff will bring it over.',
        tone: 'success',
        terminal: false,
      };
    case 'served':
      return {
        label: 'Served',
        detail: 'Your order has been served. Enjoy your meal.',
        tone: 'success',
        terminal: true,
      };
    case 'completed':
      return {
        label: 'Completed',
        detail: 'This order is complete.',
        tone: 'success',
        terminal: true,
      };
    case 'rejected':
      return {
        label: 'Could not be taken',
        detail: 'Sorry, the kitchen could not take this order. Please ask a member of staff.',
        tone: 'stop',
        terminal: true,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        detail: 'This order was cancelled. Please ask a member of staff.',
        tone: 'stop',
        terminal: true,
      };
    default:
      return {
        label: 'In progress',
        detail: 'We are checking on your order.',
        tone: 'neutral',
        terminal: false,
      };
  }
}

/** How a payment state reads to a guest. Informational only — the server is the authority. */
export function presentPayment(paymentStatus: string): string {
  switch (paymentStatus) {
    case 'paid':
      return 'Paid';
    case 'pending_payment':
      return 'Payment pending';
    case 'partially_refunded':
      return 'Partially refunded';
    case 'refunded':
      return 'Refunded';
    default:
      return 'Pay at the counter';
  }
}

/**
 * Steps in the happy path, for a progress indicator.
 *
 * `index` is the current step in this list; `-1` when the order was stopped
 * (rejected/cancelled) so the UI shows the stop message instead of a progress bar.
 */
export const STATUS_STEPS: readonly { readonly status: FulfilmentStatus; readonly label: string }[] = [
  { status: 'new', label: 'Received' },
  { status: 'accepted', label: 'Accepted' },
  { status: 'preparing', label: 'Preparing' },
  { status: 'ready', label: 'Ready' },
  { status: 'served', label: 'Served' },
];

export function stepIndexFor(status: FulfilmentStatus | string): number {
  const i = STATUS_STEPS.findIndex((step) => step.status === status);
  if (i !== -1) return i;
  if (status === 'completed') return STATUS_STEPS.length - 1;
  return -1;
}

/**
 * Is this progress step COMPLETE (shows a tick) given the order's current step?
 *
 * The last step is the finished state (served/completed). It must count as complete
 * itself: with only `index < step`, a finished order drew the number 5 on its final
 * step - the one step that was actually done looked unfinished. Returns `index < step`,
 * plus the final index when the order has reached that final step.
 */
export function isStepComplete(index: number, step: number): boolean {
  if (step < 0) return false;
  if (index < step) return true;
  const lastIndex = STATUS_STEPS.length - 1;
  return step === lastIndex && index === lastIndex;
}
