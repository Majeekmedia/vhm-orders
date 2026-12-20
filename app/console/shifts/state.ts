import type { ShiftActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialShiftState: ShiftActionState = { status: 'idle', message: null, fieldErrors: {} };
