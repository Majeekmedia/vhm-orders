import type { SignupActionState } from './actions';

/**
 * Kept out of the `'use server'` module, which may only export async functions.
 * A const exported from a `'use server'` file arrives in the client as a server
 * reference (a function) rather than the value, so `state.fieldErrors` is undefined.
 */
export const initialSignupState: SignupActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
