import type { CheckoutState } from './actions';

/**
 * Kept out of the `'use server'` module, which may only export async functions.
 *
 * A const exported from a `'use server'` file arrives in a client component as a
 * server reference (a function), not the value. The checkout form reads
 * `state.errors` when an error is shown, which would be `undefined.map` the first
 * time an order was refused. This is the same trap that crashed the signup form.
 */
export const initialCheckoutState: CheckoutState = {
  status: 'idle',
  message: null,
  errors: [],
  reference: null,
  statusToken: null,
  totalFormatted: null,
  guestToken: null,
  joined: false,
  paymentUrl: null,
};
