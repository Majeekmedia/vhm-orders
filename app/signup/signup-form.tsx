'use client';

/**
 * Public signup request form (FR-005).
 *
 * Fields: business name, contact name, email, phone, business type and venue count,
 * plus an optional message. Submitting creates a pending request for the super admin;
 * it does not create a business, user or slug.
 *
 * ## Accessibility
 *
 * - Every field has a real `<label for>`.
 * - Errors are collected into a `role="alert"` summary that links to each field, and
 *   each field carries `aria-invalid` plus `aria-describedby` pointing at its message.
 * - A success message uses `role="status"` so it is announced, not only coloured.
 */

import { useActionState } from 'react';
import { BUSINESS_TYPES, VENUE_TYPE_OPTIONS } from '@/lib/signup';
import { authLabelStyle, AUTH_BRAND } from '../auth-shell';
import { submitSignupRequestAction } from './actions';
import { initialSignupState } from './state';

const TYPE_LABELS: Record<(typeof BUSINESS_TYPES)[number], string> = {
  restaurant: 'Restaurant',
  bar: 'Bar',
  hotel: 'Hotel',
  court: 'Court',
};

export function SignupForm() {
  const [state, formAction, pending] = useActionState(submitSignupRequestAction, initialSignupState);

  if (state.status === 'submitted') {
    return (
      <div
        role="status"
        style={{
          display: 'grid',
          gap: '0.5rem',
          padding: '0.9375rem 1rem',
          background: '#f0fdf4',
          border: '1px solid #bbf7d0',
          borderRadius: 12,
          color: AUTH_BRAND.emeraldDeep,
        }}
      >
        <p style={{ margin: 0, fontWeight: 700 }}>Your request has been received.</p>
        <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>{state.message}</p>
      </div>
    );
  }

  const errors = state.fieldErrors;
  const hasErrors = Object.keys(errors).length > 0;

  return (
    <form action={formAction} style={{ display: 'grid', gap: '1rem' }} noValidate>
      {hasErrors && (
        <div
          role="alert"
          tabIndex={-1}
          style={{
            padding: '0.875rem 1rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 10,
            color: '#991b1b',
            fontSize: '0.875rem',
          }}
        >
          <strong style={{ display: 'block', marginBottom: '0.375rem' }}>There is a problem</strong>
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            {Object.entries(errors).map(([field, message]) => (
              <li key={field}>
                <a href={`#${field}`} style={{ color: '#991b1b' }}>
                  {message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.status === 'error' && state.message !== null && state.message !== 'Some details need fixing.' && (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '0.75rem 0.875rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 10,
            color: '#991b1b',
            fontSize: '0.875rem',
          }}
        >
          {state.message}
        </p>
      )}

      <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))' }}>
        <Field id="businessName" label="Business name" error={errors['businessName']}>
          <input
            id="businessName"
            name="businessName"
            required
            autoComplete="organization"
            aria-invalid={Boolean(errors['businessName'])}
            aria-describedby={errors['businessName'] ? 'businessName-error' : undefined}
            style={inputStyle(Boolean(errors['businessName']))}
          />
        </Field>

        <Field id="contactName" label="Your name" error={errors['contactName']}>
          <input
            id="contactName"
            name="contactName"
            required
            autoComplete="name"
            aria-invalid={Boolean(errors['contactName'])}
            aria-describedby={errors['contactName'] ? 'contactName-error' : undefined}
            style={inputStyle(Boolean(errors['contactName']))}
          />
        </Field>

        <Field id="email" label="Email" error={errors['email']}>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            aria-invalid={Boolean(errors['email'])}
            aria-describedby={errors['email'] ? 'email-error' : undefined}
            style={inputStyle(Boolean(errors['email']))}
          />
        </Field>

        <Field id="phone" label="Phone" error={errors['phone']}>
          <input
            id="phone"
            name="phone"
            type="tel"
            required
            autoComplete="tel"
            placeholder="0803 123 4567"
            aria-invalid={Boolean(errors['phone'])}
            aria-describedby={errors['phone'] ? 'phone-error' : undefined}
            style={inputStyle(Boolean(errors['phone']))}
          />
        </Field>

        <Field id="businessType" label="Main business type" error={errors['businessType']}>
          <select
            id="businessType"
            name="businessType"
            required
            defaultValue=""
            aria-invalid={Boolean(errors['businessType'])}
            aria-describedby={errors['businessType'] ? 'businessType-error' : undefined}
            style={inputStyle(Boolean(errors['businessType']))}
          >
            <option value="" disabled>
              Choose one
            </option>
            {BUSINESS_TYPES.map((type) => (
              <option key={type} value={type}>
                {TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>

        <Field
          id="venueCount"
          label="How many venues?"
          hint="Optional. A restaurant and a bar count as two."
          error={errors['venueCount']}
        >
          <input
            id="venueCount"
            name="venueCount"
            type="number"
            min={1}
            max={1000}
            inputMode="numeric"
            aria-invalid={Boolean(errors['venueCount'])}
            aria-describedby={
              errors['venueCount'] ? 'venueCount-error' : 'venueCount-hint'
            }
            style={inputStyle(Boolean(errors['venueCount']))}
          />
        </Field>
      </div>

      {/*
        Client decision 2026-12-24: tick every kind of venue the business has. A compound
        business (restaurant + bar + court + hotel) ticks each one, and the platform then
        knows which venue kinds and permissions to set up for them.
      */}
      <fieldset
        id="venueTypes"
        style={{
          margin: 0,
          padding: '0.875rem 1rem',
          border: errors['venueTypes'] ? '1px solid #fca5a5' : `1px solid ${AUTH_BRAND.border}`,
          borderRadius: 12,
          background: '#fffdf9',
        }}
      >
        <legend style={{ fontSize: '0.8125rem', fontWeight: 700, padding: '0 0.25rem' }}>
          What venues does your business have?
        </legend>
        <p style={{ margin: '0 0 0.625rem', fontSize: '0.75rem', color: '#8a7a62' }}>
          Tick all that apply. This tells us which venue types and permissions to set up
          for you.
        </p>
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          {VENUE_TYPE_OPTIONS.map((option) => (
            <label
              key={option.value}
              style={{
                display: 'flex',
                gap: '0.625rem',
                alignItems: 'flex-start',
                padding: '0.5rem 0.625rem',
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                name="venueTypes"
                value={option.value}
                style={{ marginTop: '0.125rem' }}
              />
              <span>
                <span style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600 }}>
                  {option.label}
                </span>
                <span style={{ display: 'block', fontSize: '0.75rem', color: '#8a7a62' }}>
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </div>
        {errors['venueTypes'] !== undefined && (
          <p id="venueTypes-error" role="alert" style={{ margin: '0.5rem 0 0', fontSize: '0.75rem', color: '#991b1b' }}>
            {errors['venueTypes']}
          </p>
        )}
      </fieldset>

      <Field id="message" label="Anything else?" hint="Optional." error={errors['message']}>
        <textarea
          id="message"
          name="message"
          rows={3}
          maxLength={1000}
          aria-invalid={Boolean(errors['message'])}
          aria-describedby={errors['message'] ? 'message-error' : 'message-hint'}
          style={{ ...inputStyle(Boolean(errors['message'])), resize: 'vertical' }}
        />
      </Field>

      <button
        type="submit"
        className="au-btn"
        disabled={pending}
        style={{
          padding: '0.8125rem 1.375rem',
          background: pending ? '#94a3b8' : AUTH_BRAND.emerald,
          color: '#ffffff',
          border: 'none',
          borderRadius: 10,
          fontSize: '0.9375rem',
          fontWeight: 700,
          cursor: pending ? 'not-allowed' : 'pointer',
          justifySelf: 'start',
        }}
      >
        {pending ? 'Sending your request...' : 'Request my customer site'}
      </button>

      <p style={{ margin: 0, fontSize: '0.75rem', color: '#8a7a62' }}>
        We only use these details to set up your business. Submitting does not create an
        account.
      </p>
    </form>
  );
}

function inputStyle(hasError: boolean): React.CSSProperties {
  return {
    padding: '0.6875rem 0.8125rem',
    border: `1px solid ${hasError ? '#dc2626' : '#d8cdbc'}`,
    borderRadius: 8,
    fontSize: '1rem',
    background: '#fffdf9',
    color: AUTH_BRAND.ink,
    width: '100%',
    boxSizing: 'border-box',
    fontFamily: AUTH_BRAND.sans,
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
  hint?: string;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: 'grid', gap: '0.3125rem' }}>
      <label htmlFor={id} style={authLabelStyle}>
        {label}
      </label>
      {children}
      {hint !== undefined && (
        <span id={`${id}-hint`} style={{ fontSize: '0.75rem', color: AUTH_BRAND.inkSoft }}>
          {hint}
        </span>
      )}
      {error !== undefined && (
        <span id={`${id}-error`} style={{ fontSize: '0.75rem', color: '#dc2626' }}>
          {error}
        </span>
      )}
    </div>
  );
}
