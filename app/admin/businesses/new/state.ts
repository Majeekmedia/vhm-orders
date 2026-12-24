import type { ProvisionFormState } from './actions';

/**
 * Kept out of the `'use server'` module, which may only export async functions.
 *
 * A const exported from a `'use server'` file is exposed to the client as a server
 * reference (a function), not the value. `provision-form.tsx` reads
 * `state.fieldErrors` on the very first render, so it crashed with
 * "Cannot convert undefined or null to object". Keeping the initial state in a
 * plain module fixes that.
 */
export const initialProvisionState: ProvisionFormState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
  createdSlug: null,
  createdBusinessId: null,
  createdOwnerAccount: false,
  ownerInviteLink: null,
};
