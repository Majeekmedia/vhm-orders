import type { StationActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialStationState: StationActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
