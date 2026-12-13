import type { StaffActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialStaffState: StaffActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
  invitationLink: null,
};
