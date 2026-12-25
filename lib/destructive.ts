/**
 * Confirmation for irreversible deletes, shared by the two delete surfaces.
 *
 * ## Why a typed word and not just a button
 *
 * Deleting a business erases venues, menu, orders, payments, ledger history and
 * staff memberships, and cannot be undone. Deleting an invitation removes the only
 * record that the invitation ever existed. A single misplaced click on a busy console
 * row must not do either — so the confirm dialog asks the person to type a word,
 * and the server re-checks it. The client-side check is presentation; the action
 * enforces it again because a server action is a public endpoint.
 *
 * Case-insensitive on purpose: the point is deliberate intent, not typing accuracy.
 * That is why it is a word that appears nowhere else in the form (a business name
 * would have to be copied exactly, including curly apostrophes, and a failed
 * confirmation teaches nothing).
 */

/** The word a person types to confirm an irreversible delete. */
export const DELETE_CONFIRM_WORD = 'DELETE';

/**
 * Whether the typed confirmation matches. Trims surrounding whitespace so a trailing
 * space from a phone keyboard does not block a deliberate confirmation, and ignores
 * case so "delete" is accepted.
 */
export function isDeleteConfirmed(typed: string): boolean {
  return typed.trim().toUpperCase() === DELETE_CONFIRM_WORD;
}
