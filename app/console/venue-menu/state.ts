import type { VenueMenuState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialVenueMenuState: VenueMenuState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
