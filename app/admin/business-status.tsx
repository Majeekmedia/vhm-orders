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
        className={t.tone === 'go' ? 'vha-btn vha-btn-primary' : 'vha-btn vha-btn-danger'}
      >
        {t.label}
      </button>
    );
  }

  return (
    <form action={action} className="vha-panel">
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="status" value={t.next} />
      <p>{t.confirm}</p>
      <div className="vha-panel-row">
        <button
          type="submit"
          disabled={pending}
          className={t.tone === 'go' ? 'vha-btn vha-btn-primary vha-btn-sm' : 'vha-btn vha-btn-danger vha-btn-sm'}
        >
          {pending ? '…' : t.label}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="vha-btn vha-btn-secondary vha-btn-sm"
        >
          Back
        </button>
      </div>
      {state.message !== null && (
        <p className="vha-state" role="status" data-tone={state.status === 'error' ? 'error' : 'ok'}>
          {state.message}
        </p>
      )}
    </form>
  );
}
