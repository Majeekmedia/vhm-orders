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
import { ADMIN_UI } from './admin-ui';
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
        style={{
          padding: '0.5rem 0.875rem',
          background: '#ffffff',
          color: ADMIN_UI.danger,
          border: `1px solid ${ADMIN_UI.dangerBorder}`,
          borderRadius: 8,
          fontSize: '0.8125rem',
          fontWeight: 700,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        Delete business
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        // Escape closes the native dialog; keep React state in step with it.
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
        style={{
          margin: 'auto',
          padding: 0,
          border: `1px solid ${ADMIN_UI.dangerBorder}`,
          borderRadius: 16,
          background: ADMIN_UI.surface,
          maxWidth: 'min(30rem, calc(100vw - 2rem))',
          width: 'calc(100vw - 2rem)',
          boxShadow: '0 24px 64px rgba(14, 25, 37, 0.35)',
          color: ADMIN_UI.ink,
          fontFamily: ADMIN_UI.sans,
        }}
      >
        <form action={action} style={{ display: 'grid', gap: '0.875rem', padding: '1.25rem' }}>
          <input type="hidden" name="businessId" value={businessId} />

          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <p
              style={{
                margin: 0,
                fontSize: '0.6875rem',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: ADMIN_UI.danger,
              }}
            >
              Permanent action
            </p>
            <h2
              id={titleId}
              style={{
                margin: 0,
                fontFamily: ADMIN_UI.serif,
                fontSize: '1.25rem',
                lineHeight: 1.15,
                color: ADMIN_UI.ink,
              }}
            >
              Delete {businessName}?
            </h2>
          </div>

          <p style={{ margin: 0, fontSize: '0.8125rem', lineHeight: 1.5, color: ADMIN_UI.inkMuted }}>
            This erases <strong style={{ color: ADMIN_UI.ink }}>every record</strong> for{' '}
            <strong style={{ color: ADMIN_UI.ink }}>/{slug}</strong> and cannot be undone: venues,
            tables, menu, orders, payments, ledger, payouts, staff memberships and invitations.
            {status === 'active' && ' Its customer site stops working immediately.'}
          </p>

          <p
            style={{
              margin: 0,
              fontSize: '0.75rem',
              lineHeight: 1.5,
              color: ADMIN_UI.inkMuted,
              padding: '0.5rem 0.625rem',
              background: ADMIN_UI.surfaceTint,
              border: `1px solid ${ADMIN_UI.border}`,
              borderRadius: 8,
            }}
          >
            <strong style={{ color: ADMIN_UI.ink }}>Kept:</strong> staff sign-in accounts (they
            simply have no business afterwards) and the platform audit log.
          </p>

          <div style={{ display: 'grid', gap: '0.375rem' }}>
            <label
              htmlFor={inputId}
              style={{ fontSize: '0.75rem', fontWeight: 700, color: ADMIN_UI.ink }}
            >
              Type {DELETE_CONFIRM_WORD} to confirm
            </label>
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
              style={{
                padding: '0.5rem 0.625rem',
                border: `1px solid ${
                  state.status === 'error' ? ADMIN_UI.dangerBorder : '#d8cdbc'
                }`,
                borderRadius: 8,
                fontSize: '0.875rem',
                fontFamily: ADMIN_UI.sans,
                color: ADMIN_UI.ink,
                background: ADMIN_UI.surfaceTint,
                width: '100%',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {state.message !== null && (
            <p
              id={`${inputId}-msg`}
              role="alert"
              style={{ margin: 0, fontSize: '0.75rem', lineHeight: 1.45, color: ADMIN_UI.danger }}
            >
              {state.message}
            </p>
          )}

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                padding: '0.5rem 0.875rem',
                background: '#ffffff',
                border: `1px solid ${ADMIN_UI.border}`,
                borderRadius: 8,
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: ADMIN_UI.inkMuted,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending || !confirmed}
              style={{
                padding: '0.5rem 0.875rem',
                background: pending || !confirmed ? '#e5c4c0' : ADMIN_UI.danger,
                border: `1px solid ${ADMIN_UI.danger}`,
                borderRadius: 8,
                fontSize: '0.8125rem',
                fontWeight: 700,
                color: '#ffffff',
                cursor: pending || !confirmed ? 'not-allowed' : 'pointer',
              }}
            >
              {pending ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
