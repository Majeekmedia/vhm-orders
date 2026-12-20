import type { ChecklistActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialChecklistState: ChecklistActionState = { status: 'idle', message: null, fieldErrors: {} };
