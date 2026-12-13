import type { BoardActionState } from './actions';

/** Kept out of the `'use server'` module, which may only export async functions. */
export const initialBoardState: BoardActionState = {
  status: 'idle',
  message: null,
};
