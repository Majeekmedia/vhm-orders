'use client';

/**
 * Approve / reject controls for a pending signup request (FR-006).
 *
 * ## Why the slug is part of the approval
 *
 * A request never captured a slug (FR-005 asks for business name, contact name,
 * email, phone, type and venue count). Approving has to pick one, and it must be
 * the admin's choice because the obvious candidate may already be taken by another
 * business. So the approval form shows a suggested slug, editable before confirming.
 *
 * ## Two-step, like the status control
 *
 * Approving provisions a whole business (roles, owner account, membership). The
 * first click opens the confirm panel; approving is the second click.
 */

import { useActionState, useState } from 'react';
import { suggestSlug } from '@/lib/slug';
import { approveSignupAction, rejectSignupAction } from './actions';
import { initialAdminState } from './state';

export function SignupRequestControls({
  requestId,
  businessName,
  canApprove,
}: {
  requestId: string;
  businessName: string;
  /** False when a slug could not be derived (unlikely, but fail closed). */
  canApprove: boolean;
}) {
  const [approveState, approveAction, approving] = useActionState(
    approveSignupAction,
    initialAdminState,
  );
  const [rejectState, rejectAction, rejecting] = useActionState(
    rejectSignupAction,
    initialAdminState,
  );
  const [open, setOpen] = useState<'none' | 'approve' | 'reject'>('none');
  const [slug, setSlug] = useState(() => suggestSlug(businessName));

  if (approveState.status === 'ok' || rejectState.status === 'ok') {
    const link = approveState.status === 'ok' ? (approveState.ownerInviteLink ?? null) : null;
    return (
      <div style={{ display: 'grid', gap: '0.5rem' }}>
        <p
          className="vha-state"
          role="status"
          data-tone={approveState.status === 'ok' ? 'ok' : 'error'}
        >
          {approveState.status === 'ok' ? approveState.message : rejectState.message}
        </p>
        {link !== null && <AdminInviteLink link={link} />}
      </div>
    );
  }

  if (open === 'approve') {
    return (
      <form action={approveAction} className="vha-panel">
        <input type="hidden" name="requestId" value={requestId} />
        <label htmlFor={`slug-${requestId}`} className="vha-field">
          Web address for {businessName}
          <input
            id={`slug-${requestId}`}
            name="slug"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            required
            className="vha-input"
          />
        </label>
        <p className="vha-hint">Customers will visit order.vhm.ng/{slug || '...'}</p>
        <div className="vha-panel-row">
          <button
            type="submit"
            disabled={approving || !canApprove}
            className="vha-btn vha-btn-primary vha-btn-sm"
          >
            {approving ? '...' : 'Approve and provision'}
          </button>
          <button
            type="button"
            onClick={() => setOpen('none')}
            className="vha-btn vha-btn-secondary vha-btn-sm"
          >
            Back
          </button>
        </div>
        {approveState.message !== null && (
          <p className="vha-state" role="alert" data-tone="error">
            {approveState.message}
          </p>
        )}
      </form>
    );
  }

  if (open === 'reject') {
    return (
      <form action={rejectAction} className="vha-panel">
        <input type="hidden" name="requestId" value={requestId} />
        <label htmlFor={`reason-${requestId}`} className="vha-field">
          Reason for rejecting {businessName}
          <textarea
            id={`reason-${requestId}`}
            name="reason"
            rows={2}
            required
            maxLength={500}
            className="vha-input"
          />
        </label>
        <p className="vha-hint">
          This reason is included in the notice sent to the applicant.
        </p>
        <div className="vha-panel-row">
          <button
            type="submit"
            disabled={rejecting}
            className="vha-btn vha-btn-danger vha-btn-sm"
          >
            {rejecting ? '...' : 'Reject request'}
          </button>
          <button
            type="button"
            onClick={() => setOpen('none')}
            className="vha-btn vha-btn-secondary vha-btn-sm"
          >
            Back
          </button>
        </div>
        {rejectState.message !== null && (
          <p className="vha-state" role="alert" data-tone="error">
            {rejectState.message}
          </p>
        )}
      </form>
    );
  }

  return (
    <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
      <button
        type="button"
        onClick={() => setOpen('approve')}
        disabled={!canApprove}
        className="vha-btn vha-btn-primary vha-btn-sm"
      >
        Approve
      </button>
      <button
        type="button"
        onClick={() => setOpen('reject')}
        className="vha-btn vha-btn-danger vha-btn-sm"
      >
        Reject
      </button>
    </div>
  );
}

/**
 * Shown once, right after a signup request is approved.
 *
 * The platform has no email sender yet, so the owner invitation link is the only
 * route for the new owner to set a password. Copy button plus the raw link as
 * selectable text (clipboard can be blocked in some browsers).
 */
function AdminInviteLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="vha-success" style={{ display: 'grid', gap: '0.375rem', maxWidth: '24rem' }}>
      <strong>Owner invitation link</strong>
      <code className="vha-code" style={{ background: '#ffffff' }}>
        {link}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        className="vha-btn vha-btn-secondary vha-btn-sm"
        style={{ justifySelf: 'start' }}
      >
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  );
}