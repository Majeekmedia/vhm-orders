import type { VariantActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialVariantState: VariantActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
