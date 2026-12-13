import type { ExtrasActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialExtrasState: ExtrasActionState = {
  status: 'idle',
  message: null,
};
