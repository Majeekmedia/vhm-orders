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
          role="status"
          style={{
            margin: 0,
            fontSize: '0.75rem',
            color: approveState.status === 'ok' ? '#166534' : '#991b1b',
          }}
        >
          {approveState.status === 'ok' ? approveState.message : rejectState.message}
        </p>
        {link !== null && <AdminInviteLink link={link} />}
      </div>
    );
  }

  if (open === 'approve') {
    return (
      <form
        action={approveAction}
        style={{
          display: 'grid',
          gap: '0.375rem',
          padding: '0.5rem',
          border: '1px solid #e2e8f0',
          borderRadius: 6,
          background: '#f8fafc',
          minWidth: '16rem',
        }}
      >
        <input type="hidden" name="requestId" value={requestId} />
        <label htmlFor={`slug-${requestId}`} style={{ fontSize: '0.75rem', fontWeight: 600 }}>
          Web address for {businessName}
        </label>
        <input
          id={`slug-${requestId}`}
          name="slug"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          required
          style={{
            padding: '0.25rem 0.375rem',
            border: '1px solid #cbd5e1',
            borderRadius: 5,
            fontSize: '0.75rem',
          }}
        />
        <p style={{ margin: 0, fontSize: '0.6875rem', color: '#64748b' }}>
          Customers will visit order.vhm.ng/{slug || '...'}
        </p>
        <div style={{ display: 'flex', gap: '0.375rem' }}>
          <button
            type="submit"
            disabled={approving || !canApprove}
            style={{
              padding: '0.25rem 0.5rem',
              background: '#166534',
              color: '#fff',
              border: 'none',
              borderRadius: 5,
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: approving ? 'not-allowed' : 'pointer',
            }}
          >
            {approving ? '...' : 'Approve and provision'}
          </button>
          <button
            type="button"
            onClick={() => setOpen('none')}
            style={{
              padding: '0.25rem 0.5rem',
              background: '#fff',
              border: '1px solid #cbd5e1',
              borderRadius: 5,
              fontSize: '0.75rem',
              cursor: 'pointer',
            }}
          >
            Back
          </button>
        </div>
        {approveState.message !== null && (
          <p role="alert" style={{ margin: 0, fontSize: '0.75rem', color: '#991b1b' }}>
            {approveState.message}
          </p>
        )}
      </form>
    );
  }

  if (open === 'reject') {
    return (
      <form
        action={rejectAction}
        style={{
          display: 'grid',
          gap: '0.375rem',
          padding: '0.5rem',
          border: '1px solid #e2e8f0',
          borderRadius: 6,
          background: '#f8fafc',
          minWidth: '16rem',
        }}
      >
        <input type="hidden" name="requestId" value={requestId} />
        <label htmlFor={`reason-${requestId}`} style={{ fontSize: '0.75rem', fontWeight: 600 }}>
          Reason for rejecting {businessName}
        </label>
        <textarea
          id={`reason-${requestId}`}
          name="reason"
          rows={2}
          required
          maxLength={500}
          style={{
            padding: '0.25rem 0.375rem',
            border: '1px solid #cbd5e1',
            borderRadius: 5,
            fontSize: '0.75rem',
          }}
        />
        <p style={{ margin: 0, fontSize: '0.6875rem', color: '#64748b' }}>
          This reason is included in the notice sent to the applicant.
        </p>
        <div style={{ display: 'flex', gap: '0.375rem' }}>
          <button
            type="submit"
            disabled={rejecting}
            style={{
              padding: '0.25rem 0.5rem',
              background: '#991b1b',
              color: '#fff',
              border: 'none',
              borderRadius: 5,
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: rejecting ? 'not-allowed' : 'pointer',
            }}
          >
            {rejecting ? '...' : 'Reject request'}
          </button>
          <button
            type="button"
            onClick={() => setOpen('none')}
            style={{
              padding: '0.25rem 0.5rem',
              background: '#fff',
              border: '1px solid #cbd5e1',
              borderRadius: 5,
              fontSize: '0.75rem',
              cursor: 'pointer',
            }}
          >
            Back
          </button>
        </div>
        {rejectState.message !== null && (
          <p role="alert" style={{ margin: 0, fontSize: '0.75rem', color: '#991b1b' }}>
            {rejectState.message}
          </p>
        )}
      </form>
    );
  }

  return (
    <div style={{ display: 'flex', gap: '0.375rem' }}>
      <button
        type="button"
        onClick={() => setOpen('approve')}
        disabled={!canApprove}
        style={{
          padding: '0.25rem 0.5rem',
          background: '#fff',
          color: '#166534',
          border: '1px solid #86efac',
          borderRadius: 5,
          fontSize: '0.75rem',
          fontWeight: 600,
          cursor: canApprove ? 'pointer' : 'not-allowed',
        }}
      >
        Approve
      </button>
      <button
        type="button"
        onClick={() => setOpen('reject')}
        style={{
          padding: '0.25rem 0.5rem',
          background: '#fff',
          color: '#991b1b',
          border: '1px solid #fca5a5',
          borderRadius: 5,
          fontSize: '0.75rem',
          fontWeight: 600,
          cursor: 'pointer',
        }}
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
    <div
      style={{
        display: 'grid',
        gap: '0.375rem',
        padding: '0.5rem',
        border: '1px solid #86efac',
        borderRadius: 6,
        background: '#f0fdf4',
        maxWidth: '24rem',
      }}
    >
      <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#166534' }}>
        Owner invitation link
      </span>
      <code
        style={{
          padding: '0.375rem',
          background: '#fff',
          border: '1px solid #cbd5e1',
          borderRadius: 5,
          fontSize: '0.6875rem',
          wordBreak: 'break-all',
          color: '#0f172a',
        }}
      >
        {link}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        style={{
          justifySelf: 'start',
          padding: '0.25rem 0.5rem',
          border: '1px solid #16a34a',
          borderRadius: 5,
          background: copied ? '#16a34a' : '#fff',
          color: copied ? '#fff' : '#166534',
          fontSize: '0.6875rem',
          fontWeight: 600,
          cursor: 'pointer',
          fontFamily: 'inherit',
        }}
      >
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  );
}