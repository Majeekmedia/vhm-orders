'use client';

/**
 * The business status control on the platform console (FR-003, FR-001).
 *
 * Three states, each with one transition:
 *
 *   pending   -> active     "Activate"    a provisioned business going live
 *   active    -> suspended  "Suspend"     FR-003: customer site stops serving
 *   suspended -> active     "Reactivate"  FR-003: data preserved, serving resumes
 *
 * ## Why Activate lives here
 *
 * Provisioning deliberately creates a business `pending` so a half-configured
 * business cannot take orders. That implies a second, deliberate step to make it
 * live - without one a business could never start selling, and FR-001's acceptance
 * ("the business slug resolves to its customer site") could never pass.
 *
 * ## Why a two-step form
 *
 * Each transition changes what customers see. The first click opens a confirmation
 * stating the consequence; only the second click submits. A mistaken click on a busy
 * console row does not take a business offline.
 */

import { useActionState, useState } from 'react';
import { ADMIN_UI } from './admin-ui';
import { setBusinessStatusAction } from './actions';
import { initialAdminState } from './state';

type BusinessStatus = 'pending' | 'active' | 'suspended';

interface Transition {
  readonly label: string;
  readonly next: 'active' | 'suspended';
  /** What will happen, shown before the confirm button is pressed. */
  readonly confirm: string;
  /** How the button and border are coloured. */
  readonly tone: 'go' | 'stop';
}

function transitionFor(status: BusinessStatus, name: string): Transition {
  if (status === 'pending') {
    return {
      label: 'Activate',
      next: 'active',
      confirm: `Activate ${name}? Its customer site will start serving and taking orders.`,
      tone: 'go',
    };
  }
  if (status === 'suspended') {
    return {
      label: 'Reactivate',
      next: 'active',
      confirm: `Reactivate ${name}? Its customer site will take orders again. No data was lost.`,
      tone: 'go',
    };
  }
  return {
    label: 'Suspend',
    next: 'suspended',
    confirm: `Suspend ${name}? Its customer site will show a "not taking orders" page and refuse orders. All data and history is kept.`,
    tone: 'stop',
  };
}

export function BusinessStatusControl({
  businessId,
  businessName,
  status,
}: {
  businessId: string;
  businessName: string;
  status: BusinessStatus;
}) {
  const [state, action, pending] = useActionState(setBusinessStatusAction, initialAdminState);
  const [open, setOpen] = useState(false);

  const t = transitionFor(status, businessName);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          padding: '0.5rem 0.875rem',
          background: t.tone === 'go' ? ADMIN_UI.emerald : '#ffffff',
          color: t.tone === 'go' ? '#ffffff' : ADMIN_UI.danger,
          border: `1px solid ${t.tone === 'go' ? ADMIN_UI.emerald : ADMIN_UI.dangerBorder}`,
          borderRadius: 8,
          fontSize: '0.8125rem',
          fontWeight: 700,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        {t.label}
      </button>
    );
  }

  return (
    <form
      action={action}
      style={{
        display: 'grid',
        gap: '0.5rem',
        padding: '0.75rem',
        border: `1px solid ${ADMIN_UI.border}`,
        borderRadius: 10,
        background: ADMIN_UI.surfaceTint,
        minWidth: '15rem',
        maxWidth: '22rem',
      }}
    >
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="status" value={t.next} />
      <p style={{ margin: 0, fontSize: '0.75rem', lineHeight: 1.45, color: ADMIN_UI.inkMuted }}>{t.confirm}</p>
      <div style={{ display: 'flex', gap: '0.375rem' }}>
        <button
          type="submit"
          disabled={pending}
          style={{
            padding: '0.4375rem 0.75rem',
            background: t.tone === 'go' ? ADMIN_UI.emerald : ADMIN_UI.dangerTint,
            color: t.tone === 'go' ? '#ffffff' : ADMIN_UI.danger,
            border: t.tone === 'go' ? 'none' : `1px solid ${ADMIN_UI.dangerBorder}`,
            borderRadius: 8,
            fontSize: '0.75rem',
            fontWeight: 700,
            cursor: pending ? 'not-allowed' : 'pointer',
          }}
        >
          {pending ? '…' : t.label}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          style={{
            padding: '0.4375rem 0.75rem',
            background: '#ffffff',
            border: `1px solid ${ADMIN_UI.border}`,
            borderRadius: 8,
            fontSize: '0.75rem',
            fontWeight: 600,
            color: ADMIN_UI.inkMuted,
            cursor: 'pointer',
          }}
        >
          Back
        </button>
      </div>
      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.75rem',
            color: state.status === 'error' ? ADMIN_UI.danger : ADMIN_UI.emeraldDeep,
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
