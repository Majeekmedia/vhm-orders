import type { AddOnState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialAddOnState: AddOnState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
