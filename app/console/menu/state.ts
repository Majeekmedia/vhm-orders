/**
 * Shared menu-action state, kept out of `actions.ts`.
 *
 * A `'use server'` module may only export async functions. Exporting a plain object
 * from it is a build-time error that does **not** surface until a request renders the
 * page — the build passes, then the page returns 500. This file exists so the initial
 * state has a home that is not inside the server-action module.
 */

import type { MenuActionState } from './actions';

export const initialMenuState: MenuActionState = {
  status: 'idle',
  message: null,
  fieldErrors: {},
};
