import type { RoleActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialRoleState: RoleActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
