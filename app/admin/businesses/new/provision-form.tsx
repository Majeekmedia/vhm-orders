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
      <div
        role="status"
        style={{
          padding: '1rem 1.25rem',
          background: '#f0fdf4',
          border: '1px solid #bbf7d0',
          borderRadius: 8,
          color: '#166534',
          fontSize: '0.9375rem',
        }}
      >
        <p style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>{state.message}</p>
        <p style={{ margin: 0, fontSize: '0.875rem' }}>
          {state.createdSlug} is created as <strong>pending</strong> — customers cannot order
          until you activate it and the owner sets up their menu.
        </p>
        <p style={{ margin: '0.5rem 0 0', fontSize: '0.875rem' }}>
          <a href={`/${state.createdSlug}`} style={{ color: '#166534', textDecoration: 'underline' }}>
            Preview /{state.createdSlug}
          </a>
          {' · '}
          <a href="/admin" style={{ color: '#166534', textDecoration: 'underline' }}>
            Back to businesses
          </a>
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} style={{ display: 'grid', gap: '1.25rem', maxWidth: '34rem' }}>
      {hasErrors && (
        <div
          role="alert"
          tabIndex={-1}
          style={{
            padding: '0.875rem 1rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            color: '#991b1b',
            fontSize: '0.875rem',
          }}
        >
          <strong style={{ display: 'block', marginBottom: '0.375rem' }}>There is a problem</strong>
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            {Object.entries(state.fieldErrors).map(([field, message]) => (
              <li key={field}>
                <a href={`#${field}`} style={{ color: '#991b1b' }}>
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
          style={inputStyle(Boolean(state.fieldErrors['name']))}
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
          <span
            aria-hidden="true"
            style={{
              padding: '0.625rem 0.5rem 0.625rem 0.75rem',
              background: '#f1f5f9',
              border: '1px solid #cbd5e1',
              borderRight: 'none',
              borderRadius: '6px 0 0 6px',
              fontSize: '0.875rem',
              color: '#64748b',
              whiteSpace: 'nowrap',
            }}
          >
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
            style={{
              ...inputStyle(Boolean(state.fieldErrors['slug'])),
              borderRadius: '0 6px 6px 0',
            }}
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
          style={inputStyle(Boolean(state.fieldErrors['ownerEmail']))}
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
          style={inputStyle(Boolean(state.fieldErrors['ownerName']))}
        />
      </Field>

      <p style={{ margin: 0, fontSize: '0.8125rem', color: '#64748b' }}>
        The business is created <strong>pending</strong> with five preset roles. It will not
        take customer orders until it is activated.
      </p>

      <button
        type="submit"
        disabled={pending}
        style={{
          padding: '0.75rem 1.125rem',
          background: pending ? '#94a3b8' : '#2563eb',
          color: '#ffffff',
          border: 'none',
          borderRadius: 6,
          fontSize: '0.9375rem',
          fontWeight: 600,
          cursor: pending ? 'not-allowed' : 'pointer',
          justifySelf: 'start',
        }}
      >
        {pending ? 'Creating…' : 'Create business'}
      </button>

      {state.message !== null && state.status === 'error' && (
        <p role="status" style={{ margin: 0, fontSize: '0.875rem', color: '#991b1b' }}>
          {state.message}
        </p>
      )}
    </form>
  );
}

function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.625rem 0.75rem',
    border: `1px solid ${invalid ? '#dc2626' : '#cbd5e1'}`,
    borderRadius: 6,
    fontSize: '0.9375rem',
    width: '100%',
    fontFamily: 'inherit',
  };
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
      <label htmlFor={id} style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        {label}
      </label>
      {children}
      {error === undefined ? (
        <p id={`${id}-hint`} style={{ margin: 0, fontSize: '0.75rem', color: '#94a3b8' }}>
          {hint}
        </p>
      ) : (
        <p id={`${id}-error`} style={{ margin: 0, fontSize: '0.8125rem', color: '#dc2626' }}>
          {error}
        </p>
      )}
    </div>
  );
}
