import type { AdminActionState } from './actions';

/**
 * Kept out of the `'use server'` module, which may only export async functions.
 *
 * A const exported from a `'use server'` file is exposed as a server reference (a
 * function), not the value. The client then reads `state.fieldErrors` from that
 * function, gets `undefined`, and crashes on `Object.keys(...)`. Keeping the
 * initial state in a plain module fixes that.
 */
export const initialAdminState: AdminActionState = { status: 'idle', message: null };
