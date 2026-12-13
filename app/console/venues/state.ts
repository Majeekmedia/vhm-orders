import type { VenueActionState } from './actions';

/** A `'use server'` module may only export async functions, so state lives here. */
export const initialVenueState: VenueActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
