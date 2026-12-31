'use client';

/**
 * Delete a business and everything it owns (client request 2026-12-25).
 *
 * ## Why this is a real modal, not an inline confirm
 *
 * Deleting a business erases every venue, menu item, order, payment, ledger entry,
 * payout, staff membership and invitation it has - permanently. Unlike suspend,
 * nothing is preserved. So the control is deliberately harder to reach than every
 * other button on the card:
 *
 *   1. The button is danger-outlined and sits apart from the status control.
 *   2. Opening it shows exactly what will go and what will NOT (sign-in accounts
 *      and the platform audit log survive - the dialog says so).
 *   3. The person types DELETE before the submit button enables. The server action
 *      checks the word again, because a server action is a public endpoint.
 *
 * `<dialog>` with `showModal()` is used rather than a hand-rolled overlay: the
 * browser then renders it in the top layer, makes the rest of the page inert,
 * traps focus, wires Escape to cancel and labels the dialog from
 * `aria-labelledby`. All of that is accessibility work this file does not have
 * to re-implement or get subtly wrong.
 *
 * ## Result handling
 *
 * On success the server revalidates /admin and this card is unmounted with the
 * business, so there is no success state to render here. On refusal (open payout,
 * wrong word, database error) the dialog stays open and shows the message, because
 * the business is still there and the person needs to know why.
 */

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { deleteBusinessAction } from './actions';
import { initialAdminState } from './state';
import { DELETE_CONFIRM_WORD, isDeleteConfirmed } from '@/lib/destructive';

export function DeleteBusinessControl({
  businessId,
  businessName,
  slug,
  status,
}: {
  businessId: string;
  businessName: string;
  slug: string;
  status: 'pending' | 'active' | 'suspended';
}) {
  const [state, action, pending] = useActionState(deleteBusinessAction, initialAdminState);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputId = useId();
  const titleId = useId();

  // Open/close the native dialog with the React state that drives its content.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const confirmed = isDeleteConfirmed(typed);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTyped('');
          setOpen(true);
        }}
        className="vha-btn vha-btn-danger"
      >
        Delete business
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="vha-dialog"
        // Escape closes the native dialog; keep React state in step with it.
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      >
        <form action={action} className="vha-dialog-body">
          <input type="hidden" name="businessId" value={businessId} />

          <p className="vha-dialog-eyebrow">Permanent action</p>
          <h2 id={titleId} className="vha-dialog-title">
            Delete {businessName}?
          </h2>

          <p className="vha-dialog-text">
            This erases <strong>every record</strong> for <strong>/{slug}</strong> and cannot be
            undone: venues, tables, menu, orders, payments, ledger, payouts, staff memberships and
            invitations.
            {status === 'active' && ' Its customer site stops working immediately.'}
          </p>

          <p className="vha-dialog-note">
            <strong>Kept:</strong> staff sign-in accounts (they simply have no business
            afterwards) and the platform audit log.
          </p>

          <label htmlFor={inputId} className="vha-field">
            Type {DELETE_CONFIRM_WORD} to confirm
            <input
              id={inputId}
              name="confirmDelete"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={state.status === 'error' ? true : undefined}
              aria-describedby={state.message !== null ? `${inputId}-msg` : undefined}
              className="vha-input"
            />
          </label>

          {state.message !== null && (
            <p id={`${inputId}-msg`} role="alert" className="vha-state" data-tone="error">
              {state.message}
            </p>
          )}

          <div className="vha-dialog-actions">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="vha-btn vha-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending || !confirmed}
              className="vha-btn vha-confirm-delete"
            >
              {pending ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
