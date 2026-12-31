'use client';

/**
 * Provisioning form (FR-001).
 *
 * The slug preview matters more than it looks: the slug is a URL segment *and* a
 * DNS label, and "what will the customer's address be" is the question an admin
 * actually has. Showing `order.vhm.ng/<slug>` as they type answers it before the
 * business exists rather than after.
 */

import { useActionState, useState } from 'react';
import { suggestSlug } from '@/lib/slug';
import { provisionFormAction } from './actions';
import { initialProvisionState } from './state';

export function ProvisionForm() {
  const [state, formAction, pending] = useActionState(
    provisionFormAction,
    initialProvisionState,
  );

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  // Once the admin types a slug, stop overwriting it from the name. Guessing after
  // they have expressed a preference is the most annoying kind of helpfulness.
  const [slugTouched, setSlugTouched] = useState(false);

  const effectiveSlug = slugTouched ? slug : suggestSlug(name);
  const hasErrors = Object.keys(state.fieldErrors).length > 0;

  if (state.status === 'created' && state.createdSlug !== null) {
    return (
      <div role="status" className="vha-success">
        <strong>{state.message}</strong>
        <p style={{ margin: '0 0 0.5rem' }}>
          {state.createdSlug} is created as <strong>pending</strong> — customers cannot order
          until you activate it and the owner sets up their menu.
        </p>
        {state.ownerInviteLink !== null && <OwnerInviteCopy link={state.ownerInviteLink} />}
        <p style={{ margin: '0.5rem 0 0' }}>
          <a href={`/${state.createdSlug}`} style={{ color: 'inherit', textDecoration: 'underline' }}>
            Preview /{state.createdSlug}
          </a>
          {' · '}
          <a href="/admin" style={{ color: 'inherit', textDecoration: 'underline' }}>
            Back to businesses
          </a>
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="vha-form">
      {hasErrors && (
        <div role="alert" tabIndex={-1} className="vha-danger-note">
          <strong style={{ display: 'block', marginBottom: '0.375rem' }}>There is a problem</strong>
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            {Object.entries(state.fieldErrors).map(([field, message]) => (
              <li key={field}>
                <a href={`#${field}`} style={{ color: 'inherit' }}>
                  {message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Field
        id="name"
        label="Business name"
        hint="Shown to customers at the top of their site."
        error={state.fieldErrors['name']}
      >
        <input
          id="name"
          name="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Zema Global"
          className="vha-input"
          aria-invalid={state.fieldErrors['name'] !== undefined ? true : undefined}
        />
      </Field>

      <Field
        id="slug"
        label="Web address"
        hint={
          effectiveSlug === ''
            ? 'Leave blank to derive it from the business name.'
            : `Customers visit order.vhm.ng/${effectiveSlug}`
        }
        error={state.fieldErrors['slug']}
      >
        <div style={{ display: 'flex', alignItems: 'stretch' }}>
          <span aria-hidden="true" className="vha-prefix">
            order.vhm.ng/
          </span>
          <input
            id="slug"
            name="slug"
            value={effectiveSlug}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value);
            }}
            placeholder="zema"
            className="vha-input vha-input-joined"
            aria-invalid={state.fieldErrors['slug'] !== undefined ? true : undefined}
          />
        </div>
      </Field>

      <Field
        id="ownerEmail"
        label="Owner email"
        hint="They receive an invitation to set a password. If they already have an account, it is reused."
        error={state.fieldErrors['ownerEmail']}
      >
        <input
          id="ownerEmail"
          name="ownerEmail"
          type="email"
          required
          autoComplete="off"
          placeholder="owner@example.com"
          className="vha-input"
          aria-invalid={state.fieldErrors['ownerEmail'] !== undefined ? true : undefined}
        />
      </Field>

      <Field
        id="ownerName"
        label="Owner name"
        hint="How they appear in the console and the audit log."
        error={state.fieldErrors['ownerName']}
      >
        <input
          id="ownerName"
          name="ownerName"
          required
          placeholder="Zema Owner"
          className="vha-input"
          aria-invalid={state.fieldErrors['ownerName'] !== undefined ? true : undefined}
        />
      </Field>

      <p className="vha-hint">
        The business is created <strong>pending</strong> with five preset roles. It will not
        take customer orders until it is activated.
      </p>

      <button
        type="submit"
        disabled={pending}
        className="vha-btn vha-btn-primary"
        style={{ justifySelf: 'start' }}
      >
        {pending ? 'Creating…' : 'Create business'}
      </button>

      {state.message !== null && state.status === 'error' && (
        <p role="status" className="vha-state" data-tone="error">
          {state.message}
        </p>
      )}
    </form>
  );
}

/**
 * The owner has no password yet, and the platform sends no email. So the invite
 * link is the ONLY way the owner can get in: show it once, with a copy button,
 * and say plainly what to do with it.
 *
 * The link is rendered as text rather than an anchor so it can be copied from a
 * screen share or a screenshot; the Copy button covers the normal case.
 */
export function OwnerInviteCopy({ link, note }: { link: string; note?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (insecure context, or the user declined the prompt).
      // The link is visible and selectable, so there is a fallback.
      setCopied(false);
    }
  }

  return (
    <div className="vha-invite">
      <p className="vha-invite-title">Send this link to the owner</p>
      <p className="vha-invite-text">
        {note ??
          'They open it, set a password, and become the owner of this business. The link works once and expires in 7 days.'}
      </p>
      <div className="vha-link-row">
        <code className="vha-code" style={{ flex: '1 1 16rem', minWidth: 0 }}>
          {link}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          className="vha-btn vha-btn-secondary"
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  error: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: 'grid', gap: '0.375rem' }}>
      <label htmlFor={id} className="vha-field">
        {label}
      </label>
      {children}
      {error === undefined ? (
        <p id={`${id}-hint`} className="vha-hint">
          {hint}
        </p>
      ) : (
        <p id={`${id}-error`} className="vha-state" data-tone="error">
          {error}
        </p>
      )}
    </div>
  );
}
