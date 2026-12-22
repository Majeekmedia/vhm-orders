import type { PayoutRequestState } from './actions';

/**
 * Kept out of the `'use server'` module, which may only export async functions.
 * See the same note in `app/t/[token]/state.ts`.
 */
export const initialPayoutRequestState: PayoutRequestState = {
  status: 'idle',
  message: null,
};
