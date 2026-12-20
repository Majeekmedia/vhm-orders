import type { TaskActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialTaskState: TaskActionState = { status: 'idle', message: null, fieldErrors: {} };
