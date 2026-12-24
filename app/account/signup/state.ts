import type { CustomerSignupState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialCustomerSignupState: CustomerSignupState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
